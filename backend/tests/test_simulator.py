"""Phase 2: simulator determinism and statistical properties of the demo data."""
import json

import numpy as np
import pandas as pd
import pytest

from etl.calendar import build_events
from etl.common import DERIVED_DIR, REPORTS_DIR, load_yaml
from simulator.sim import SimInputs, checksum, simulate


def small_inputs(n_shops=300, n_weeks=60) -> SimInputs:
    rng = np.random.default_rng(7)
    cells = pd.DataFrame({
        "affluence_index": rng.random(30), "women_share": rng.uniform(0.45, 0.55, 30),
        "youth_share": rng.uniform(0.15, 0.25, 30), "dist_university_km": rng.uniform(0, 40, 30),
        "dist_college_km": rng.uniform(0, 20, 30), "pop_density_km2": rng.uniform(50, 20000, 30),
        "n_tea_estate": rng.integers(0, 2, 30), "n_industrial": 0, "haor_flag": rng.integers(0, 2, 30),
        "pop_total": 1000.0}, index=[f"c{i}" for i in range(30)])
    weeks = pd.date_range("2023-01-02", periods=n_weeks, freq="W-MON")
    wx = pd.DataFrame([(u, w, 15 + 10 * np.sin(i / 8), 28 + 6 * np.sin(i / 8), 75.0)
                       for u in ("U1", "U2") for i, w in enumerate(weeks)],
                      columns=["upazila_id", "week_start", "tmin_c", "tmax_c", "humidity_pct"])
    shops = pd.DataFrame({"shop_id": np.arange(n_shops), "h3": rng.choice(cells.index, n_shops),
                          "upazila_id": rng.choice(["U1", "U2", "SCC"], n_shops),
                          "district_id": rng.choice(["D1", "D2"], n_shops), "shop_type": "shpt_6",
                          "importance": rng.choice(["shpi_1", "shpi_2", None], n_shops)})
    events = build_events(load_yaml("calendar_bd.yaml"))[["event_key", "start_date", "end_date"]]
    return SimInputs(shops=shops, cells=cells, weather=wx, events=events, weeks=weeks, weather_upazila={"SCC": "U1"})


@pytest.fixture(scope="module")
def cfg_small():
    cfg = load_yaml("simulator.yaml")
    return {**cfg, "coverage_shops": 200}


def test_same_seed_identical_output(cfg_small):
    products = load_yaml("products.yaml")["products"]
    a = simulate(small_inputs(), cfg_small, products)
    b = simulate(small_inputs(), cfg_small, products)
    assert checksum(a.sales) == checksum(b.sales)
    pd.testing.assert_frame_equal(a.sales, b.sales)
    pd.testing.assert_frame_equal(a.truth["series"], b.truth["series"])


def test_different_seed_differs(cfg_small):
    products = load_yaml("products.yaml")["products"]
    a = simulate(small_inputs(), cfg_small, products)
    b = simulate(small_inputs(), {**cfg_small, "seed": cfg_small["seed"] + 1}, products)
    assert checksum(a.sales) != checksum(b.sales)


def test_expected_scaled_and_demand_unbiased(cfg_small):
    products = load_yaml("products.yaml")["products"]
    r = simulate(small_inputs(), cfg_small, products)
    assert r.summary["expected_units_per_day"] == pytest.approx(cfg_small["scale_units_per_day"], rel=1e-6)
    assert r.summary["demand_units_per_day"] == pytest.approx(cfg_small["scale_units_per_day"], rel=0.05)
    assert 0.025 <= r.summary["stockout_share_series_weeks"] <= 0.055


def test_full_run_reproducible_from_db():
    """Re-simulating from the DB inputs with the stored seed reproduces the loaded demo data exactly."""
    from sqlalchemy import text

    from app.db import get_engine
    from simulator.run import load_inputs
    cfg = load_yaml("simulator.yaml")
    products = load_yaml("products.yaml")["products"]
    with get_engine().connect() as c:
        out = c.execute(text("""select outputs from engine_runs where engine = 'etl.simulator' and status = 'succeeded'
                                order by started_at desc limit 1""")).scalar()
    res = simulate(load_inputs(out["company_id"], cfg), cfg, products)
    assert checksum(res.sales) == out["checksum"]


def test_demo_data_in_db(q):
    cfg = load_yaml("simulator.yaml")
    cid = q("select id from companies where slug = 'demo'").id.iloc[0]
    p = q("select sku, source_tag from products where company_id = :c", c=cid)
    assert len(p) == 12 and (p.source_tag == "estimated").all()
    s = q("""select count(*) n, sum(qty) units, count(distinct week_start) weeks, min(week_start) first,
                    bool_and(source_tag = 'simulated') sim, avg(stockout_flag::int) so from sales_weekly
             where company_id = :c""", c=cid).iloc[0]
    assert s.sim and str(s["first"]) == str(cfg["start_week"])
    per_day = s.units / (s.weeks * 7)
    assert 0.9 * cfg["scale_units_per_day"] <= per_day <= 1.0 * cfg["scale_units_per_day"]
    syn = q("""select count(*) n, bool_and(source_tag = 'simulated') sim, bool_and(company_id = :c) own
               from shops where source = 'simulator'""", c=cid).iloc[0]
    assert syn.n > 0 and syn.sim and syn.own


def test_statistical_shape():
    summ = json.loads((REPORTS_DIR / "phase_2_simulator_summary.json").read_text())
    st = summ["plots"]["stats"]
    z = st["zero_share_median_by_tier"]
    assert z["A"] < z["B"] < z["C"] and z["C"] > 0.5                       # many zero weeks, fewer for tier A
    pre, post = st["eid_peak_index_weeks_-2_to_-1"], st["eid_post_index_weeks_1_to_2"]
    assert all(pre[c] > post[c] for c in pre)                                  # pre-Eid peak, drop after
    assert np.median(list(pre.values())) > 1.1
    sachet = list(st["sachet_share_by_affluence_quintile"].values())
    assert sachet[0] > sachet[-1]                                             # more sachets in poorer areas
    assert 0.03 <= summ["summary"]["stockout_share_series_weeks"] <= 0.05
    for f in summ["plots"]["files"].values():
        assert (REPORTS_DIR / f).exists()
    if (DERIVED_DIR / "simulator").exists():  # not in git: a fresh checkout (CI) has no simulator output
        assert (DERIVED_DIR / "simulator" / "series.parquet").exists()
