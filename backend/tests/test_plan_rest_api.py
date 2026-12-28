# ruff: noqa: F811
"""The rest of the plan over the API: prices with a start day, invoices, what shops say about money, goods from the company, reports, news."""
from datetime import timedelta
from io import BytesIO

import pytest
from PIL import Image
from sqlalchemy import text

from tests.test_day_plan_api import D, begin, clock, get, plan, send, w  # noqa: F401
from tests.test_day_plan_api import _clock  # noqa: F401
from tests.test_distribution_flow import answer, book, bring, cl, entry, goods, key, level, shop_order, visit, x  # noqa: F401

NEXT = D + timedelta(days=1)


def price(x, ptr, on, code=200, who="boss"):
    return send(x, who, "POST", f"/trade/prices/{x.p}", {"ptr": ptr, "from_day": str(on)}, code)


def my_price(x):
    return next(p["price"] for p in get(x, "o", "/shops/me/products") if p["id"] == x.p)


def delivered(x, qty=2, **kw):
    o = shop_order(x, {x.p: qty})
    answer(x, o["id"])
    bring(x, o["id"], {x.p: qty}, **kw)
    return o["id"]


def picture(x, who, path, code=201):
    b = BytesIO()
    Image.new("RGB", (40, 40), "red").save(b, "JPEG")
    r = cl.post(path, headers=x.h[who], files={"photo": ("p.jpg", b.getvalue(), "image/jpeg")})
    assert r.status_code == code, r.text
    return r.json()


def test_a_price_counts_from_its_day_and_old_orders_keep_theirs(x):
    before = shop_order(x, {x.p: 1})
    price(x, 120, NEXT)
    assert my_price(x) == 100
    clock(NEXT, 9)
    assert my_price(x) == 120  # nobody wrote anything yet
    assert shop_order(x, {x.p: 1})["total"] == 120
    assert next(o for o in get(x, "o", "/shops/me/orders") if o["id"] == before["id"])["total"] == 100
    row = next(r for r in get(x, "boss", "/trade/prices") if r["id"] == x.p)
    assert (row["price"], row["changes"][0]["old_ptr"], row["changes"][0]["waiting"]) == (120, 100, False)
    price(x, 125, NEXT)  # a correction on the same day keeps the price from before
    assert next(r for r in get(x, "boss", "/trade/prices") if r["id"] == x.p)["changes"][0]["old_ptr"] == 100
    assert my_price(x) == 125


def test_price_rules_and_roles(x):
    price(x, 120, D - timedelta(days=1), 422)
    price(x, 0, NEXT, 422)
    price(x, 120, NEXT, 403, who="d1")
    send(x, "boss", "POST", "/trade/prices/999999999", {"ptr": 5, "from_day": str(NEXT)}, 404)
    assert cl.get("/trade/prices").status_code == 401
    rows = price(x, 120, NEXT)
    pid = next(r for r in rows if r["id"] == x.p)["changes"][0]["id"]
    assert cl.delete(f"/trade/prices/{x.p}/{pid}", headers=x.h["boss"]).status_code == 200
    assert cl.delete(f"/trade/prices/{x.p}/{pid}", headers=x.h["boss"]).status_code == 404


def test_a_direct_edit_is_kept_as_a_change(x):
    p = get(x, "boss", f"/products/{x.p}")
    send(x, "boss", "PUT", f"/products/{x.p}", p | {"ptr": 90}, 200)
    assert next(r for r in get(x, "boss", "/trade/prices") if r["id"] == x.p)["changes"][0]["old_ptr"] == 100


def test_a_stopped_product_leaves_the_lists_but_not_the_books(x):
    oid = delivered(x)
    send(x, "boss", "PUT", f"/trade/products/{x.p}/sale", {"on_sale": False}, 200)
    assert x.p not in {p["id"] for p in get(x, "o", "/shops/me/products")}
    assert x.p not in {p["id"] for p in get(x, "s1", "/field/sr/products")}
    shop_order(x, {x.p: 1}, 422)
    assert get(x, "o", f"/shops/me/orders/{oid}/invoices")["invoices"][0]["total"] == 200
    assert cl.delete(f"/products/{x.p}", headers=x.h["boss"]).status_code == 409


def test_one_invoice_for_each_delivery(x):
    o = shop_order(x, {x.p: 5})
    answer(x, o["id"])
    assert get(x, "d1", f"/trade/dealer/orders/{o['id']}/invoices")["invoices"] == []
    bring(x, o["id"], {x.p: 3}, next_day=str(NEXT), collected_amount=100)
    clock(NEXT, 10)
    bring(x, o["id"], {x.p: 2}, collected_amount=0)
    a, b = get(x, "o", f"/shops/me/orders/{o['id']}/invoices")["invoices"]
    assert (a["number"], a["total"], a["paid"], b["number"], b["total"]) == (f"{o['order_no']}/1", 300, 100, f"{o['order_no']}/2", 200)
    assert get(x, "boss", f"/trade/dealer/orders/{o['id']}/invoices")["order"]["order_no"] == o["order_no"]
    get(x, "d2", f"/trade/dealer/orders/{o['id']}/invoices", 404)
    with x.eng.begin() as c:  # a delivery from before each try had its own record
        c.execute(text("delete from delivery_trips where order_id = :o"), {"o": o["id"]})
    [one] = get(x, "o", f"/shops/me/orders/{o['id']}/invoices")["invoices"]
    assert (one["total"], one["paid"]) == (500, 100)


def test_a_reported_payment_counts_after_the_dealer_found_it(x):
    delivered(x, collected_amount=0)
    k = key()
    say = {"amount": 150, "method": "bkash", "reference": "TX1", "client_key": k}
    send(x, "o", "POST", "/shops/me/payments", say | {"reference": None}, 422)
    for _ in range(2):  # sent twice, kept once
        rows = send(x, "o", "POST", "/shops/me/payments", say, 201)
    assert len(rows) == 1 and book(x)["owed"] == 200
    send(x, "o", "POST", "/shops/me/payments", say | {"client_key": key()}, 409)
    mid = rows[0]["id"]
    assert get(x, "d1", "/trade/dealer/today")["messages"] == 1
    send(x, "d2", "POST", f"/trade/dealer/messages/{mid}/answer", {"accept": True}, 404)
    send(x, "d1", "POST", f"/trade/dealer/messages/{mid}/answer", {"accept": False}, 422)
    send(x, "d1", "POST", f"/trade/dealer/messages/{mid}/answer", {"accept": True}, 200)
    send(x, "d1", "POST", f"/trade/dealer/messages/{mid}/answer", {"accept": True}, 409)
    b = book(x)
    assert b["owed"] == 50 and next(e for e in b["entries"] if e["kind"] == "delivery")["open"] == 50


def test_a_wrong_entry_is_taken_back_and_a_wrong_delivery_gets_a_credit(x):
    oid = delivered(x, collected_amount=0)
    entry(x, due_added=80)
    old = next(e for e in book(x)["entries"] if e["kind"] == "older_due")
    say = {"entry_kind": "ledger", "entry_id": old["id"], "note": "Never had this"}
    [m] = send(x, "o", "POST", "/shops/me/disputes", say, 201)
    send(x, "o", "POST", "/shops/me/disputes", say, 409)
    send(x, "o", "POST", "/shops/me/disputes", say | {"entry_id": 999999999}, 404)
    send(x, "d1", "POST", f"/trade/dealer/messages/{m['id']}/answer", {"accept": True}, 200)
    assert book(x)["owed"] == 200
    rows = send(x, "o", "POST", "/shops/me/disputes", {"entry_kind": "order", "entry_id": oid, "note": "One piece was missing"}, 201)
    path = f"/trade/dealer/messages/{rows[0]['id']}/answer"
    send(x, "d1", "POST", path, {"accept": True}, 422)
    send(x, "d1", "POST", path, {"accept": True, "credit": 201}, 422)
    send(x, "d1", "POST", path, {"accept": True, "credit": 100, "answer": "Right"}, 200)
    assert book(x)["owed"] == 100 and "adjust" in {e["kind"] for e in book(x)["entries"]}
    assert get(x, "o", "/shops/me/messages")[0]["status"] == "accepted"


def test_goods_of_the_company_are_counted_once(x):
    with x.eng.begin() as c:
        c.execute(text("update products set case_size = 12 where id = :p"), {"p": x.p})
    lift = {"dealer_id": x.d1, "day": str(D), "lines": [{"product_id": x.p, "cartons": 2}]}
    send(x, "boss", "PUT", "/trade/liftings", lift, 200)
    [wait] = get(x, "d1", "/trade/dealer/receipts")
    assert wait["lines"][0]["sent"] == 24 and get(x, "d1", "/trade/dealer/today")["receipts"] == 1
    goods(x, "count", {x.p: 1})  # this dealer keeps stock here
    path = f"/trade/dealer/receipts/{D}"
    send(x, "d1", "POST", path, {"lines": []}, 422)
    send(x, "d1", "POST", path, {"lines": [{"product_id": x.p, "qty": 23}]}, 422)  # a difference needs a note
    send(x, "d2", "POST", path, {"lines": [{"product_id": x.p, "qty": 24}]}, 404)
    assert send(x, "d1", "POST", path, {"lines": [{"product_id": x.p, "qty": 23}], "note": "One broken"}, 200) == []
    send(x, "d1", "POST", path, {"lines": [{"product_id": x.p, "qty": 24}]}, 409)
    assert level(x)["store"] == 24
    send(x, "boss", "PUT", "/trade/liftings", lift, 409)
    [r] = get(x, "boss", "/trade/receipts")
    assert r["differs"] and (r["lines"][0]["sent"], r["lines"][0]["got"]) == (24, 23)


def test_shop_settings_close_and_warn(x):
    path = f"/trade/dealer/shops/{x.shop['a1']}/settings"
    send(x, "d1", "PUT", path, {"credit_limit": 500, "owner_name": "New Owner", "phone": "01712345678"}, 200)
    assert book(x)["credit_limit"] == 500 and book(x)["owner_name"] == "New Owner"
    assert get(x, "o", "/shops/me/account")["credit_limit"] == 500
    shops = [s for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"]]
    assert next(s for s in shops if s["id"] == x.shop["a1"])["credit_limit"] == 500
    waiting = shop_order(x, {x.p: 1})
    assert next(o for o in get(x, "d1", "/trade/dealer/orders")["orders"] if o["id"] == waiting["id"])["shop_owed"] == 0
    send(x, "d1", "PUT", path, {"closed": "temporary"}, 200)
    shop_order(x, {x.p: 1}, 409)
    assert x.shop["a1"] not in {s["id"] for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"]}
    p = get(x, "d1", f"/trade/dealer/day-plan?day={NEXT}")
    assert x.shop["a1"] not in {s["id"] for m in p["salesmen"] for s in m["shops"]} | {s["id"] for s in p["rest"]}
    send(x, "d2", "PUT", path, {}, 404)
    send(x, "d1", "PUT", path, {"phone": "12"}, 422)
    send(x, "s1", "PUT", path, {}, 403)


def test_why_no_order_and_when_to_come_back(x):
    begin(x)
    v = send(x, "s1", "POST", "/field/sr/visits", {"shop_id": x.shop["a1"], "lon": x.lon, "lat": x.lat})
    end = f"/field/sr/visits/{v['id']}/end"
    send(x, "s1", "POST", end, {"outcome": "no_need", "lines": [{"product_id": x.p, "qty": 1}]}, 422)
    send(x, "s1", "POST", end, {"followup_day": str(D)}, 422)
    send(x, "s1", "POST", end, {"outcome": "owner_away", "comment": "His son says tomorrow", "followup_day": str(NEXT)})
    p = get(x, "d1", f"/trade/dealer/day-plan?day={NEXT}")
    shop = next(s for s in [s for m in p["salesmen"] for s in m["shops"]] + p["rest"] if s["id"] == x.shop["a1"])
    assert "followup" in {r["code"] for r in shop["reasons"]}


def test_another_salesman_takes_the_rest_of_the_day(x):
    visit(x, "a1")
    path, ask = "/trade/dealer/day-plan/hand-over", {"from_salesman": x.sr[0], "to_salesman": x.sr[1]}
    send(x, "d1", "POST", path, {"from_salesman": x.sr[0], "to_salesman": x.sr[2]}, 422)
    r = send(x, "d1", "POST", path, ask)
    assert r["moved"] == 1
    lists = {m["id"]: {s["id"] for s in m["shops"]} for m in r["salesmen"]}
    assert (lists[x.sr[0]], lists[x.sr[1]]) == ({x.shop["a1"]}, {x.shop["a2"]})
    assert {s["id"] for z in get(x, "s2", "/field/sr/routes")["routes"] for s in z["shops"]} == {x.shop["a2"]}
    send(x, "d1", "POST", path, ask, 409)
    # everything is given away: the whole market must not come back
    send(x, "d1", "POST", path, {"from_salesman": x.sr[1], "to_salesman": x.sr[0]})
    assert get(x, "s2", "/field/sr/routes")["routes"] == []


def test_proof_photos_and_place(x):
    oid = shop_order(x, {x.p: 1})["id"]
    answer(x, oid)
    picture(x, "d1", f"/trade/dealer/orders/{oid}/photos", 409)
    begin(x)
    bring(x, oid, {x.p: 1}, who="s1", lon=91.8, lat=24.9)
    p = picture(x, "s1", f"/field/sr/orders/{oid}/photos")
    picture(x, "s2", f"/field/sr/orders/{oid}/photos", 404)
    o = next(o for o in get(x, "d1", "/trade/dealer/orders")["orders"] if o["id"] == oid)
    assert o["photos"] == [p] and o["trips"][0]["lon"] == 91.8
    assert cl.get(f"/trade/dealer/photos/{p['id']}", headers=x.h["d1"]).headers["content-type"] == "image/jpeg"
    assert cl.get(f"/trade/dealer/photos/{p['id']}", headers=x.h["d2"]).status_code == 404
    assert cl.get(f"/shops/me/proofs/{p['id']}", headers=x.h["o"]).status_code == 200
    rid = send(x, "o", "POST", "/shops/me/returns", {"product_id": x.p, "qty": 1, "reason": "damaged", "client_key": key()}, 201)["id"]
    for _ in range(4):
        picture(x, "o", f"/shops/me/returns/{rid}/photos")
    picture(x, "o", f"/shops/me/returns/{rid}/photos", 409)
    assert len(get(x, "d1", "/trade/dealer/returns")[0]["photos"]) == 4


def test_refill_from_deliveries(x):
    for n in (0, 7, 14):
        clock(D + timedelta(days=n), 12)
        delivered(x, 4)
    clock(D + timedelta(days=21), 12)
    r = get(x, "o", "/shops/me/refill")
    assert [(p["product_id"], p["qty"], p["state"]) for p in r["products"]] == [(x.p, 4, "due")]
    get(x, "s1", f"/field/sr/shops/{x.shop['a1']}/refill", 409)  # no market on that day


def test_reports_of_dealer_salesman_and_company(x):
    delivered(x, 3, collected_amount=100)
    visit(x, "a2", lines=[{"product_id": x.p, "qty": 1}])
    entry(x, paid=50, method="bkash")
    r = get(x, "d1", "/trade/dealer/period")
    assert (r["sales"], r["collected"], r["orders"]) == (300, 150, 2)
    assert {m["method"]: m["amount"] for m in r["money"]} == {"cash": 100, "bkash": 50}
    assert (r["products"][0]["qty"], r["shops"][0]["name"]) == (3, "a1")
    assert get(x, "d2", "/trade/dealer/period")["sales"] == 0
    get(x, "d1", "/trade/dealer/period?date_from=2026-12-02&date_to=2026-12-01", 422)
    m = get(x, "s1", "/field/sr/month")
    assert (m["visits"], m["visits_with_order"], m["amount"]) == (1, 1, 0)
    d = {q["name"]: q for q in get(x, "boss", "/trade/overview")["dealers"]}
    assert (d["D1"]["waiting"], d["D1"]["owed"], d["D1"]["sales"], d["D1"]["low_stock"]) == (1, 150, 300, None)
    assert d["D2"]["owed"] == 0
    assert {"order", "money"} <= {q["kind"] for q in get(x, "boss", "/trade/audit")}
    get(x, "d1", "/trade/overview", 403)
    get(x, "d1", "/trade/audit", 403)


def test_news_and_what_is_new(x):
    o = shop_order(x, {x.p: 1})
    n = get(x, "d1", "/news")
    assert n["unread"] == 1 and n["items"][0]["kind"] == "new_order"
    assert get(x, "d2", "/news")["unread"] == 0
    answer(x, o["id"])
    mine = get(x, "o", "/news")
    assert [i["kind"] for i in mine["items"]] == ["order_placed"]
    assert cl.post("/news/seen", headers=x.h["o"], json={"up_to": mine["items"][0]["at"]}).status_code == 204
    assert get(x, "o", "/news")["unread"] == 0
    get(x, "s1", "/news")
    get(x, "boss", "/news", 403)
    assert cl.get("/news").status_code == 401


@pytest.mark.parametrize("path", ["/trade/dealer/receipts", "/trade/dealer/messages", "/trade/dealer/period"])
def test_only_the_dealer_opens_the_dealers_pages(x, path):
    assert cl.get(path).status_code == 401
    get(x, "s1", path, 403)
