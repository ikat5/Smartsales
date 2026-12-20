"""Phase 3: upload validation (section 6.6) and the load job."""
from datetime import date, timedelta

import pytest
from sqlalchemy import text

from app.jobs import run_pending

MON = date(2026, 1, 5)  # a Monday


def _csv(header, rows) -> bytes:
    return ("\n".join([",".join(header)] + [",".join(map(str, r)) for r in rows]) + "\n").encode("utf-8")


def _up(world, kind, raw, h="h_a"):
    r = world["client"].post("/uploads", headers=world[h], data={"kind": kind}, files={"file": (f"{kind}.csv", raw)})
    assert r.status_code == 201, r.text
    return r.json()


def _checks(rep, severity):
    return {i["check"] for i in rep["issues"] if i["severity"] == severity}


def _load(world, up):
    r = world["client"].post(f"/uploads/{up['upload_id']}/confirm", headers=world["h_a"])
    assert r.status_code == 202, r.text
    assert run_pending() >= 1
    job = world["client"].get(f"/jobs/{r.json()['job_id']}", headers=world["h_a"]).json()
    assert job["status"] == "succeeded", job
    return job["result"]


@pytest.fixture(scope="module")
def clean_a(world):
    assert world["client"].delete("/company/data", headers=world["h_a"]).status_code == 200
    return world


def test_templates(world):
    cl = world["client"]
    assert set(cl.get("/uploads/templates").json()["required_files"]) == {"shops", "products", "sales"}
    assert cl.get("/uploads/templates/sales.csv").text.startswith("week_start,shop_id,sku,qty")


def test_rejects_non_utf8_and_missing_columns(clean_a):
    up = _up(clean_a, "shops", "shop_id,name,lat,lon\n1,Café,24.9,91.9\n".encode("latin-1"))
    assert up["status"] == "rejected" and "encoding" in _checks(up["report"], "error")
    up = _up(clean_a, "sales", _csv(["shop_id", "sku"], [["S1", "P1"]]))
    assert up["status"] == "rejected" and "columns" in _checks(up["report"], "error")
    assert clean_a["client"].post(f"/uploads/{up['upload_id']}/confirm", headers=clean_a["h_a"]).status_code == 409


def test_shops_checks_and_load(clean_a, sylhet_points, eng):
    pts, upazila = sylhet_points
    p0, p1 = pts.iloc[0], pts.iloc[1]
    raw = _csv(["shop_id", "name", "lat", "lon", "tier", "upazila"], [
        ["S1", "মা স্টোর", p0.lat, p0.lon, "A", ""],      # Bangla name, valid
        ["S2", "No GPS shop", "", "", "", upazila],      # imputed from upazila
        ["S3", "Lost shop", "", "", "", "Nowhere"],      # no GPS, unknown upazila
        ["S4", "Dhaka shop", 23.81, 90.41, "", ""],      # outside Sylhet
        ["S1", "Duplicate", p0.lat, p0.lon, "", ""],     # duplicate key
        ["S5", "Odd tier", p1.lat, p1.lon, "Z", ""],     # tier warning only
    ])
    up = _up(clean_a, "shops", raw)
    rep = up["report"]
    assert up["status"] == "validated"
    assert (rep["rows_in"], rep["rows_valid"], rep["rows_excluded"]) == (6, 3, 3)
    assert {"gps_missing", "outside_sylhet", "duplicate"} <= _checks(rep, "error")
    assert {"gps_missing", "tier"} <= _checks(rep, "warning")
    assert rep["stats"]["bangla_text_rows"] == 1 and rep["stats"]["shops_gps_imputed"] == 1
    assert _load(clean_a, up)["rows_written"] == 3
    with eng.connect() as c:
        rows = c.execute(text("select ext_id, name, gps_imputed, source_tag, tier, union_or_ward_id from shops "
                              "where company_id = :a order by ext_id"), {"a": clean_a["a"]}).all()
    assert [r.ext_id for r in rows] == ["S1", "S2", "S5"]
    assert rows[0].name == "মা স্টোর" and rows[0].tier == "A" and rows[2].tier is None
    assert rows[1].gps_imputed and all(r.source_tag == "real" and r.union_or_ward_id for r in rows)
    status = clean_a["client"].get(f"/uploads/{up['upload_id']}", headers=clean_a["h_a"]).json()["status"]
    assert status == "loaded"
    assert clean_a["client"].post(f"/uploads/{up['upload_id']}/confirm", headers=clean_a["h_a"]).status_code == 409


def test_products_load(clean_a):
    up = _up(clean_a, "products", _csv(["sku", "name", "mrp", "ptr"],
                                        [["P1", "Lotion", 320, 272], ["P2", "Soap", 60, 50], ["P3", "Odd", 10, 12]]))
    assert up["report"]["rows_valid"] == 3 and "price" in _checks(up["report"], "warning")
    assert _load(clean_a, up)["rows_written"] == 3


def test_sales_checks_and_load(clean_a, eng):
    rows = [[MON + timedelta(weeks=w), "S1", "P1", 5 + w, "", "no", "no"] for w in range(4)]
    rows += [
        [MON, "S1", "NOPE", 3, "", "", ""],                         # unknown product
        [MON, "S9", "P1", 3, "", "", ""],                           # unknown shop
        ["15/01/2026", "S1", "P2", 3, "", "", ""],                  # bad date format
        [MON + timedelta(weeks=1), "S2", "P2", -2, -100, "", ""],   # return: kept, warning
        [MON + timedelta(days=2), "S5", "P2", 4, "", "maybe", ""],  # bad boolean
        [MON + timedelta(days=9), "S5", "P1", 1, "", "yes", ""],    # Wednesday -> its Monday
    ]
    up = _up(clean_a, "sales", _csv(["week_start", "shop_id", "sku", "qty", "value", "stockout_flag", "promo_flag"],
                                     rows))
    rep = up["report"]
    assert (rep["rows_in"], rep["rows_valid"]) == (10, 6)
    assert {"unknown_product", "unknown_shop", "date", "boolean"} <= _checks(rep, "error")
    assert {"returns", "week_start", "history"} <= _checks(rep, "warning")
    assert rep["forecast_blocked"] is True and rep["stats"]["history_weeks"] == 4
    assert _load(clean_a, up)["rows_written"] == 6
    with eng.connect() as c:
        r = c.execute(text("""select s.week_start, s.qty, s.value, s.stockout_flag, s.source_tag from sales_weekly s
                              join shops sh on sh.id = s.shop_id where s.company_id = :a and sh.ext_id = 'S5'"""),
                      {"a": clean_a["a"]}).one()
        ret = c.execute(text("""select s.qty, s.value from sales_weekly s join shops sh on sh.id = s.shop_id
                                where s.company_id = :a and sh.ext_id = 'S2'"""), {"a": clean_a["a"]}).one()
    assert r.week_start == MON + timedelta(weeks=1) and r.stockout_flag and r.source_tag == "real"
    assert float(r.value) == 272.0  # blank value = qty x PTR
    assert (ret.qty, float(ret.value)) == (-2, -100)


def test_daily_sales_are_summed_into_weeks(clean_a, eng):
    rows = [[MON + timedelta(days=d), "S1", "P2", 2] for d in range(3)]
    rows += [[MON + timedelta(weeks=w), "S1", "P2", 1] for w in range(1, 14)]
    up = _up(clean_a, "sales", _csv(["date", "shop_id", "sku", "qty"], rows))
    rep = up["report"]
    assert rep["stats"]["daily_rows_aggregated"] and rep["forecast_blocked"] is False
    assert "history" not in _checks(rep, "warning")  # 14 weeks: no short-history warning
    assert _load(clean_a, up)["rows_written"] == 16  # every day is stored
    with eng.connect() as c:
        qty = c.execute(text("""select s.qty from sales_weekly s join products p on p.id = s.product_id
                                join shops sh on sh.id = s.shop_id where s.company_id = :a and p.sku = 'P2'
                                and sh.ext_id = 'S1' and s.week_start = :w"""), {"a": clean_a["a"], "w": MON}).scalar()
    assert qty == 6


def _week_qty(eng, cid, week):
    with eng.connect() as c:
        return c.execute(text("""select s.qty from sales_weekly s join products p on p.id = s.product_id join shops sh
            on sh.id = s.shop_id where s.company_id = :a and p.sku = 'P2' and sh.ext_id = 'S1' and s.week_start = :w"""),
                         {"a": cid, "w": week}).scalar()


def test_days_uploaded_one_by_one_add_up(clean_a, eng):
    week, head = MON + timedelta(weeks=20), ["date", "shop_id", "sku", "qty"]
    day = lambda d, q: _up(clean_a, "sales", _csv(head, [[week + timedelta(days=d), "S1", "P2", q]]))  # noqa: E731
    _load(clean_a, day(0, 10))
    _load(clean_a, day(1, 5))
    assert _week_qty(eng, clean_a["a"], week) == 15
    _load(clean_a, day(1, 6))  # a corrected Tuesday replaces Tuesday only
    assert _week_qty(eng, clean_a["a"], week) == 16
    h = clean_a["client"].get("/company/sales-history", headers=clean_a["h_a"]).json()
    assert h["open_week_last_day"] == str(week + timedelta(days=1)) and h["next_week"] == str(week)

    _load(clean_a, _up(clean_a, "sales", _csv(["week_start", "shop_id", "sku", "qty"], [[week, "S1", "P2", 40]])))
    assert _week_qty(eng, clean_a["a"], week) == 40  # a weekly total replaces the days
    rep = day(2, 3)["report"]
    assert "weekly_total" in _checks(rep, "error") and rep["rows_valid"] == 0
    assert clean_a["client"].get("/company/sales-history", headers=clean_a["h_a"]).json()["open_week_last_day"] is None


def test_salesmen_and_visits(clean_a, eng):
    _load(clean_a, _up(clean_a, "salesmen", _csv(["salesman_id", "name"], [["M1", "Rahim"]])))
    up = _up(clean_a, "visits", _csv(["salesman_id", "shop_id", "visit_ts", "productive", "lines"],
                                      [["M1", "S1", "2026-01-05 10:30", "yes", 3], ["M2", "S1", "2026-01-05 11:00", "", ""]]))
    assert up["report"]["rows_valid"] == 1 and "unknown_salesman" in _checks(up["report"], "error")
    _load(clean_a, up)
    _load(clean_a, _up(clean_a, "visits", _csv(["salesman_id", "shop_id", "visit_ts", "productive", "lines"],
                                                [["M1", "S1", "2026-01-05 10:30", "yes", 3]])))  # same file again
    with eng.connect() as c:
        n = c.execute(text("select count(*) from visits where company_id = :a"), {"a": clean_a["a"]}).scalar()
    assert n == 1  # re-loading does not duplicate visits


def test_failed_load_marks_upload_failed(clean_a, eng):
    up = _up(clean_a, "products", _csv(["sku", "name"], [["P9", "Gone"]]))
    with eng.begin() as c:  # simulate the stored file disappearing before the worker runs
        c.execute(text("update uploads set path = null where id = :id"), {"id": up["upload_id"]})
    r = clean_a["client"].post(f"/uploads/{up['upload_id']}/confirm", headers=clean_a["h_a"])
    run_pending()
    job = clean_a["client"].get(f"/jobs/{r.json()['job_id']}", headers=clean_a["h_a"]).json()
    assert job["status"] == "failed" and job["error"]
    assert clean_a["client"].get(f"/uploads/{up['upload_id']}", headers=clean_a["h_a"]).json()["status"] == "failed"


def test_stock_counts_with_on_order(clean_a, eng):
    up = _up(clean_a, "stock", _csv(["week_start", "shop_id", "sku", "qty_on_hand", "qty_on_order"],
                                     [[MON, "S1", "P1", 12, 4], [MON, "S1", "P2", 3, ""], [MON, "S1", "P1", -1, ""],
                                      [MON, "S1", "P2", 5, -2]]))
    rep = up["report"]
    assert rep["rows_valid"] == 2 and "negative" in " ".join(i["check"] for i in rep["issues"])
    assert _load(clean_a, up)["rows_written"] == 2
    with eng.connect() as c:
        rows = {r.sku: (r.qty_on_hand, r.qty_on_order) for r in c.execute(text(
            """select p.sku, s.qty_on_hand, s.qty_on_order from stock_weekly s join products p on p.id = s.product_id
               where s.company_id = :a"""), {"a": clean_a["a"]})}
    assert rows == {"P1": (12, 4), "P2": (3, None)}
