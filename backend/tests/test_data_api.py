"""The company's pages over the collected data: filters, product history, files, quality, retry, campaigns, and who may see them."""
import io
from datetime import timedelta

import openpyxl
import pytest
from sqlalchemy import text

from app import security
from app.collect import calendar, explore, worker
from tests.test_collect import LATER, hour, rows, run
from tests.test_day_plan_api import D, _clock, cl, clock, get, send, w  # noqa: F401
from tests.test_distribution_flow import answer, bring, goods, key, shop_order, visit, x  # noqa: F401


@pytest.fixture
def m(x):  # noqa: F811
    """`x` with a company user and three orders: a1 orders P and Q (Q cut to 1), a2 orders P with the salesman, and one is cancelled."""
    with x.eng.begin() as c:
        calendar.ensure(c)
        uid = security.create_user(c, f"m-{key()[:8]}@test.local", "a-long-password", "company_user", x.cid)
        x.h["m"] = {"Authorization": f"Bearer {security.issue_token(uid, 'company_user')}"}
    goods(x, "receive", {x.p: 8, x.p2: 9})
    x.o1 = shop_order(x, {x.p: 8, x.p2: 4})["id"]
    answer(x, x.o1, lines=[{"product_id": x.p, "qty": 8}, {"product_id": x.p2, "qty": 1}], reason="Not enough goods")
    bring(x, x.o1, {x.p: 8, x.p2: 1})
    x.o2 = visit(x, "a2", lines=[{"product_id": x.p, "qty": 3}])["id"]
    x.o3 = shop_order(x, {x.p: 2})["id"]
    send(x, "o", "POST", f"/shops/me/orders/{x.o3}/cancel", None)
    run(x)
    return x


def tab(m, name, code=200, **q):
    r = cl.get(f"/data/table/{name}", params=q, headers=m.h["m"])
    assert r.status_code == code, r.text
    return r.json() if q.get("format", "json") == "json" else r


def test_every_table_answers_in_every_form(m):
    for name in explore.TABLES:
        t = tab(m, name)
        assert {"columns", "rows", "total"} <= t.keys(), name
        shown = {c["key"] for c in t["columns"]}
        for r in t["rows"]:
            assert shown <= r.keys() and r["source_tag"], name
        for c in t["columns"]:
            if c["sortable"]:
                tab(m, name, sort=c["key"], desc=False)
        assert tab(m, name, format="csv").text.count("\n") == t["total"] + 1, name
        sheet = openpyxl.load_workbook(io.BytesIO(tab(m, name, format="xlsx").content)).active
        assert len(list(sheet.rows)) == t["total"] + 1, name
        tab(m, name, q="x%_\\", date_from=str(D), date_to=str(D), product_id=m.p, shop_id=m.shop["a1"], district="none", upazila="none", union="none", shop_type="t", tier="A", sku="P", dealer_id=1)


def test_products_with_and_without_orders(m):
    t = tab(m, "products")
    p, q = (next(r for r in t["rows"] if r["id"] == i) for i in (m.p, m.p2))
    assert (p["orders"], p["ordered"], p["delivered"], p["cancelled"], p["open_qty"], p["shops"], p["ordered_value"]) == (3, 13, 8, 2, 3, 2, 1300)
    assert (q["ordered"], q["delivered"], q["cancelled"], q["cancelled_value"], q["avg_price"]) == (4, 1, 3, 150, 50)
    assert (p["stock"], p["dealers_out"]) == (0, 1) and q["stock"] == 8
    with m.eng.begin() as c:
        c.execute(text("insert into products (company_id, sku, name, attrs, source_tag) values (:c, 'NEVER', 'Never ordered', '{}', 'real')"), {"c": m.cid})
    never = next(r for r in tab(m, "products")["rows"] if r["sku"] == "NEVER")
    assert (never["orders"], never["ordered"], never["avg_price"], never["stock"]) == (0, 0, None, None)
    assert "NEVER" not in [r["sku"] for r in tab(m, "products", shop_id=m.shop["a1"])["rows"]]


def test_15_filters_and_files_say_the_same(m):
    assert tab(m, "lines")["total"] == 4
    assert tab(m, "lines", product_id=m.p)["total"] == 3
    assert tab(m, "lines", shop_id=m.shop["a2"])["total"] == 1
    assert tab(m, "lines", status="cancelled")["total"] == 1
    assert tab(m, "lines", channel="salesman", salesman_id=m.sr[0])["total"] == 1
    assert tab(m, "lines", date_from=str(D + timedelta(days=1)))["total"] == 0
    assert tab(m, "lines", q=tab(m, "lines", shop_id=m.shop["a2"])["rows"][0]["order_no"])["total"] == 1
    page = [tab(m, "lines", limit=1, offset=i)["rows"][0] for i in range(4)]
    assert len({(r["order_id"], r["product_id"]) for r in page}) == 4
    text_file = tab(m, "lines", product_id=m.p, format="csv")
    assert text_file.headers["content-type"].startswith("text/csv") and text_file.text.count("\n") == 4 and "salesgate_lines.csv" in text_file.headers["content-disposition"]
    tab(m, "lines", 422, sort="company_id")
    tab(m, "lines", 422, date_from=str(D), date_to=str(D - timedelta(days=1)))
    tab(m, "nothing", 422)
    tab(m, "lines", 422, issue="nothing")


def test_a_name_that_is_a_formula_stays_a_name(m):
    with m.eng.begin() as c:
        c.execute(text("update products set name = '=1+1' where id = :p"), {"p": m.p})
    assert "'=1+1" in tab(m, "products", format="csv").text
    sheet = openpyxl.load_workbook(io.BytesIO(tab(m, "products", format="xlsx").content)).active
    assert "'=1+1" in [r[0].value for r in sheet.rows]


def test_a_file_that_is_too_large_is_refused_and_not_cut(m, monkeypatch):
    monkeypatch.setattr(explore, "MAX_FILE", 3)
    assert "too many" in tab(m, "lines", 422, format="csv").json()["detail"]


def test_product_and_order_in_detail(m):
    send(m, "m", "PUT", f"/products/{m.p}", {"sku": "P", "name": "P", "ptr": 120, "mrp": 150, "brand": "B", "launched_on": str(D - timedelta(days=30))})
    p = get(m, "m", f"/data/products/{m.p}")
    assert [(float(r["old_ptr"]), float(r["ptr"])) for r in p["prices"]] == [(100, 120)] and p["avg_price"] == 100 and p["ptr"] == 120
    assert p["stocks"][0]["stock"] == 0 and p["stocks"][0]["stockout"] and p["age_days"] == 30
    assert p["weeks"][-1]["ordered"] == 13
    o = get(m, "m", f"/data/orders/{m.o1}")
    assert [e["status"] for e in o["history"]] == ["requested", "placed", "part_delivered"] or [e["status"] for e in o["history"]] == ["requested", "placed", "delivered"]
    assert o["completed_at"] and o["cancelled"] is None and {ln["product_id"]: ln["ordered"] for ln in o["lines"]} == {m.p: 8, m.p2: 4}
    assert len(o["trips"]) == 1 and {e["status"] for e in o["work"]} == {"done"} and o["stock_moves"]
    assert get(m, "m", f"/data/orders/{m.o3}")["cancelled"]["actor_role"] == "shop"
    get(m, "m", "/data/orders/999999999", 404), get(m, "m", "/data/products/999999999", 404)


def test_overview_and_the_people(m):
    o = get(m, "m", "/data/overview")
    assert (o["orders"], o["items"], o["shops"], o["products"], o["ordered"], o["delivered"], o["cancelled"], o["by_salesman"]) == (3, 4, 2, 2, 17, 9, 5, 1)
    assert [(s["day"], s["ordered"]) for s in o["series"]] == [(str(D), 17)] and o["top"][0]["id"] == m.p
    sr = next(r for r in tab(m, "salesmen")["rows"] if r["id"] == m.sr[0])
    assert (sr["orders"], sr["visits"], sr["no_order_visits"], sr["ordered"]) == (1, 1, 0, 3)
    d = tab(m, "dealers")["rows"][0]
    assert (d["received"], d["ordered"], d["delivered"], d["products_out"]) == (17, 17, 9, 1)
    assert (d["received_value"], d["stock_value"]) == (1250, 400)  # 8 P at 100 and 9 Q at 50 came; 8 Q are left
    v = tab(m, "visits")["rows"][0]
    assert (v["result"], v["order_id"], v["days_since"]) == ("order", m.o2, None)
    assert get(m, "m", "/data/options")["products"]


def test_an_empty_company_gets_empty_answers(x):  # noqa: F811
    with x.eng.begin() as c:
        uid = security.create_user(c, f"m-{key()[:8]}@test.local", "a-long-password", "company_user", x.cid)
        x.h["m"] = {"Authorization": f"Bearer {security.issue_token(uid, 'company_user')}"}
    assert get(x, "m", "/data/overview")["orders"] == 0
    assert get(x, "m", "/data/quality")["success_pct"] is None
    for name in explore.TABLES:
        tab(x, name)


def test_quality_finds_what_is_missing_and_tries_again(m, monkeypatch):
    q = get(m, "m", "/data/quality")
    n = {i["key"]: i["lines"] for i in q["issues"]}
    assert q["success_pct"] == 100 and n["no_brand"] == 4 and n["no_place"] == 0 and q["invalid"] == 0
    assert tab(m, "lines", issue="no_brand")["total"] == 4
    monkeypatch.setattr(worker, "totals", lambda *_: 1 / 0)
    o = shop_order(m, {m.p2: 1})["id"]
    for _ in range(8):
        worker.run_batch(LATER, m.cid)
        LATER_ = LATER + timedelta(days=1)
        with m.eng.begin() as c:
            c.execute(text("update data_events set next_at = :a where company_id = :c and status = 'waiting'"), {"a": hour(1), "c": m.cid})
    q = get(m, "m", "/data/quality")
    assert q["events"]["failed"] == 1 and q["success_pct"] == 75 and LATER_
    bad = tab(m, "events", status="failed")["rows"][0]
    assert (bad["order_id"], bad["tries"], bad["error"]) == (o, 8, "ZeroDivisionError: division by zero")
    monkeypatch.undo()
    assert send(m, "m", "POST", "/data/quality/retry", {"ids": [bad["id"]]}) == {"again": 1, "worked": 1}
    assert get(m, "m", "/data/quality")["events"]["failed"] == 0


def test_campaigns_are_linked_and_never_changed(m):
    body = {"name": "Winter offer", "kind": "discount", "discount_pct": 10, "from_day": str(D), "to_day": str(D + timedelta(days=5)), "products": [m.p]}
    send(m, "m", "POST", "/data/promotions", body | {"to_day": str(D - timedelta(days=1))}, 422)
    send(m, "m", "POST", "/data/promotions", body | {"discount_pct": None}, 422)
    send(m, "m", "POST", "/data/promotions", body | {"products": [999999999]}, 422)
    i = send(m, "m", "POST", "/data/promotions", body, 201)["id"]
    shop_order(m, {m.p: 1})
    assert {r["promotion"] for r in tab(m, "lines", product_id=m.p)["rows"]} == {"Winter offer"} and {r["promotion"] for r in tab(m, "lines", product_id=m.p2)["rows"]} == {None}
    assert get(m, "m", "/data/promotions")[0]["orders"] == 4
    assert cl.delete(f"/data/promotions/{i}", headers=m.h["m"]).status_code == 204
    assert cl.delete(f"/data/promotions/{i}", headers=m.h["m"]).status_code == 404
    assert get(m, "m", "/data/promotions")[0]["removed_at"] and {r["promotion"] for r in tab(m, "lines")["rows"]} == {None}


def test_the_weekly_table_has_weeks_without_orders_and_knows_an_empty_store(m):
    clock(D + timedelta(days=21), 12)
    monday = D - timedelta(days=D.weekday())
    t = tab(m, "weekly", product_id=m.p, shop_id=m.shop["a1"], sort="week_start", desc=False)
    assert [(r["week_start"], r["ordered"], r["delivered"], r["cancelled"]) for r in t["rows"]] == [(str(monday), 10, 8, 2), (str(monday + timedelta(days=7)), 0, 0, 0), (str(monday + timedelta(days=14)), 0, 0, 0)]
    first, second = t["rows"][:2]
    assert first["stockout_days"] == 7 - D.weekday() and second["stockout_days"] == 7 and second["stock_start"] == 0  # no sales, but there was nothing to sell
    assert tab(m, "weekly", product_id=m.p2, shop_id=m.shop["a1"])["rows"][0]["stockout_days"] == 0
    assert first["season"] == "spring" and first["ramadan_days"] == 7 and first["list_price"] == 100
    area = tab(m, "area-weekly", product_id=m.p, sort="week_start", desc=False)["rows"]
    assert (area[0]["ordered"], area[0]["shops_ordered"], area[1]["ordered"]) == (13, 2, 0)
    clock(D, 12)
    assert tab(m, "weekly")["total"] == 0  # this week is not over


def test_14_only_the_company_itself(m):
    paths = ["/data/overview", "/data/options", "/data/quality", "/data/promotions", f"/data/products/{m.p}", f"/data/orders/{m.o1}", *(f"/data/table/{n}" for n in explore.TABLES)]
    for path in paths:
        assert cl.get(path).status_code == 401, path
        for who in ("d1", "s1", "o"):
            assert cl.get(path, headers=m.h[who]).status_code == 403, (path, who)
    for who in ("d1", "s1", "o"):
        send(m, who, "POST", "/data/quality/retry", {}, 403)
        send(m, who, "POST", "/data/promotions", {}, 403)
    get(m, "m", "/admin/calendar", 403)
    send(m, "m", "POST", "/admin/calendar", {"event_key": "eid_ul_fitr", "day": "2027-03-10"}, 403)
    # another company sees nothing of it
    with m.eng.begin() as c:
        other = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'Other', '{}') returning id"), {"s": f"oth-{key()[:8]}"}).scalar()
        uid = security.create_user(c, f"x-{key()[:8]}@test.local", "a-long-password", "company_user", other)
    try:
        h = {"Authorization": f"Bearer {security.issue_token(uid, 'company_user')}"}
        assert cl.get("/data/overview", headers=h).json()["orders"] == 0
        for n in explore.TABLES:
            if n != "calendar":  # the public calendar is the same for all
                assert cl.get(f"/data/table/{n}", headers=h).json()["rows"] == [], n
        assert cl.get(f"/data/orders/{m.o1}", headers=h).status_code == 404 and cl.get(f"/data/products/{m.p}", headers=h).status_code == 404
        assert cl.post("/data/quality/retry", json={"ids": [r["id"] for r in rows(m, "select id from data_events where company_id = :c")]}, headers=h).json() == {"again": 0, "worked": 0}
    finally:
        with m.eng.begin() as c:
            c.execute(text("delete from users where id = :u"), {"u": uid})
            c.execute(text("delete from companies where id = :c"), {"c": other})
