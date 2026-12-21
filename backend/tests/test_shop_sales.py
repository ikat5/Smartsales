"""Shop sales per day for the dashboard: weekly totals, daily files, a mix of both, and the endpoint."""
from datetime import date, timedelta

import pandas as pd
import pytest
from sqlalchemy import text

from app.shop_sales import daily_series

MON = date(2026, 12, 7)


def _weeks(*rows):
    return pd.DataFrame([(w, v, t) for w, v, t in rows], columns=["week_start", "sales", "tags"])


def _days(*rows):
    return pd.DataFrame([(d, v, t) for d, v, t in rows], columns=["day", "sales", "tags"])


def test_no_sales_gives_no_days():
    assert daily_series(_weeks(), _days(), 30) == {"last_day": None, "rows": [], "latest": None}


def test_a_weekly_total_ends_on_its_sunday_and_is_spread_as_an_estimate():
    r = daily_series(_weeks((MON - timedelta(7), 1400.0, ["real"]), (MON, 700.0, ["real"])), _days(), 8)
    assert r["last_day"] == "2026-12-13"
    assert [x["sales"] for x in r["rows"]] == [200.0] + [100.0] * 7
    assert {x["source_tag"] for x in r["rows"]} == {"estimated"}
    assert r["latest"] == {"start": "2026-12-07", "end": "2026-12-13", "sales": 700.0, "previous": 1400.0, "source_tag": "real"}


def test_daily_files_keep_their_real_days_and_end_on_the_last_one():
    r = daily_series(_weeks((MON, 30.0, ["real"])), _days((MON, 10.0, ["real"]), (MON + timedelta(1), 20.0, ["real"])), 3)
    assert r["rows"] == [{"day": "2026-12-06", "sales": 0.0, "source_tag": "real", "spread": False}, {"day": "2026-12-07", "sales": 10.0, "source_tag": "real", "spread": False},
                         {"day": "2026-12-08", "sales": 20.0, "source_tag": "real", "spread": False}]
    assert r["latest"] == {"start": "2026-12-08", "end": "2026-12-08", "sales": 20.0, "previous": 10.0, "source_tag": "real"}


def test_a_week_with_days_and_a_weekly_total_adds_up_once():
    r = daily_series(_weeks((MON, 800.0, ["real"])), _days((MON, 100.0, ["real"])), 7)
    assert [x["sales"] for x in r["rows"]] == [200.0] + [100.0] * 6
    assert r["latest"]["sales"] == 800.0 and r["latest"]["previous"] is None


def test_simulated_sales_stay_simulated_and_zero_weeks_work():
    r = daily_series(_weeks((MON, 0.0, ["real", "simulated"])), _days(), 1)
    assert r["rows"] == [{"day": "2026-12-13", "sales": 0.0, "source_tag": "simulated", "spread": True}]
    assert r["latest"]["source_tag"] == "simulated"


@pytest.fixture
def one_sale(world, eng):
    with eng.begin() as c:
        sid = c.execute(text("""insert into shops (company_id, ext_id, name, source, source_tag, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, geom)
            select :a, 'SS-1', 'Sale shop', 'upload', 'real', id, id, 'x', false, '{}', st_pointonsurface(geom) from admin_units
            where is_base_unit order by id limit 1 returning id"""), {"a": world["a"]}).scalar()
        pid = c.execute(text("""insert into products (company_id, sku, name, attrs, source_tag) values (:a, 'SS-P', 'Sale product', '{}', 'real')
            returning id"""), {"a": world["a"]}).scalar()
        c.execute(text("""insert into sales_weekly (company_id, shop_id, product_id, week_start, qty, value, stockout_flag, promo_flag, source_tag)
            values (:a, :s, :p, :w, 7, 700, false, false, 'real')"""), {"a": world["a"], "s": sid, "p": pid, "w": MON})
    yield
    with eng.begin() as c:
        c.execute(text("delete from shops where id = :i"), {"i": sid})
        c.execute(text("delete from products where id = :i"), {"i": pid})


def test_endpoint_reads_only_the_callers_company(world, one_sale):
    cl = world["client"]
    r = cl.get("/company/shop-sales?days=7", headers=world["h_a"]).json()
    assert r["last_day"] == "2026-12-13" and sum(x["sales"] for x in r["rows"]) == pytest.approx(700)
    assert cl.get("/company/shop-sales", headers=world["h_b"]).json() == {"last_day": None, "rows": [], "latest": None}


def test_endpoint_refuses_no_login_and_a_bad_period(world):
    assert world["client"].get("/company/shop-sales").status_code == 401
    assert world["client"].get("/company/shop-sales?days=0", headers=world["h_a"]).status_code == 422
