"""A company with no sales (and no products) still gets a demand index, hotspots and possible shop locations."""
import shutil

import numpy as np
import pandas as pd
import pytest

from engines import data as D
from engines import forecast as F
from engines import run as RUN
from engines import starter as ST
from tests.test_engines_golden import world as tiny


@pytest.fixture(scope="module")
def index():
    w = tiny()
    prods = pd.DataFrame({"product_id": [-1, -2], "category": ["cream", "never_seen"], "attrs": [{}, {}]})
    flat = dict(cold=0, heat=0, humidity=0, festival=0)
    cat = [{"category": "cream", "sensitivity": dict(flat, cold=1.0, festival=1.0)}, {"category": "other", "sensitivity": flat}]
    units = pd.DataFrame({"id": ["u1", "u2"], "population": [1000, 3000]})
    cells = w["cells"].assign(pop_total=10.0, union_or_ward_id=["u1", "u2"] * (len(w["cells"]) // 2))
    return lambda first: ST.forecast(prods, units, cells, w["hier"], w["weather"], {"p1": "p1", "p2": "p2"}, w["events"],
                                     cat, D.load_yaml("simulator.yaml"), pd.Timestamp(first), 8)


def test_index_follows_cold_weather_and_festivals(index):
    winter, _, weeks = index("2024-01-01")
    summer, _, _ = index("2024-07-01")
    eid, drivers, _ = index("2024-03-18")
    cream = lambda a: a[(a.level == "division") & (a.product_id == -1)].set_index("week_start").p50  # noqa: E731
    assert len(weeks) == 8 and cream(winter).mean() > 110 > 90 > cream(summer).mean()
    assert cream(eid).idxmax() == pd.Timestamp("2024-04-01")   # the last full week before Eid on 11 April
    assert "eid_ul_fitr" in set(drivers[drivers.product_id == -1].driver)


def test_index_has_every_unit_and_no_invented_units_or_money(index):
    a, _, _ = index("2024-01-01")
    assert set(a.level) == set(F.LEVELS) and np.isfinite(a.p50).all() and (a.p50 > 0).all()
    assert a[["p10", "p90", "value_p50"]].isna().all().all()


def test_company_without_any_data_gets_forecast_hotspots_and_locations(world):
    cl, h, cid = world["client"], world["h_b"], world["b"]
    try:
        out = RUN.run_engine(cid, "all")
        assert {e: r["status"] for e, r in out.items()} == {
            e: "succeeded" if e in RUN.NO_SALES else "needs_sales" for e in RUN.ENGINES}
        prods = cl.get("/engines/products", headers=h).json()
        assert len(prods) == 5 and cl.get("/products", headers=h).json() == []   # nothing written to the company
        assert cl.get("/company", headers=h).json()["has_sales"] is False        # the website hides the other pages
        f = cl.get("/engines/forecast", headers=h).json()
        assert f["basis"] == "starter" and f["tag"] == "estimated" and len(f["rows"]) == 8 and f["drivers"]
        assert all(r["value_p50"] is None for r in f["rows"])
        assert cl.get("/engines/forecast/metrics", headers=h).status_code == 200
        hs = cl.get("/engines/hotspots", headers=h, params={"product_id": prods[0]["id"]}).json()
        assert hs["basis"] == "starter" and len(hs["hotspots"]) == 20 and len(hs["locations"]) == 20
        assert all(x["shops_nearby"] > 0 and x["label"] for x in hs["locations"])
        assert cl.get("/engines/distribution", headers=h).status_code == 404
        with pytest.raises(ValueError, match="needs sales"):
            RUN.run_engine(cid, "targets")
    finally:
        cl.delete("/company/data", headers=h)
        shutil.rmtree(D.CACHE / str(cid), ignore_errors=True)
