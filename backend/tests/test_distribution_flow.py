"""Order to payment with stock: both order ways, several deliveries, returns, the khata and the day closing. Own company, removed afterwards."""
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text

from app import security
from tests.test_day_plan_api import D, _clock, begin, clock, cl, get, plan, send, w  # noqa: F401  (fixtures and helpers of the same small company)

T = D + timedelta(days=1)


def key():
    return str(uuid.uuid4())


@pytest.fixture
def x(w):  # noqa: F811
    """`w` with a second product, a shop owner of a1, and today's list a1 + a2 for salesman 1."""
    with w.eng.begin() as c:
        w.p2 = c.execute(text("insert into products (company_id, sku, name, ptr, attrs, source_tag) values (:c, 'Q', 'Q', 50, '{}', 'real') returning id"),
                         {"c": w.cid}).scalar()
        uid = security.create_user(c, f"o-{uuid.uuid4().hex[:8]}@test.local", "a-long-password", "shop", w.cid)
        c.execute(text("update users set shop_id = :s where id = :u"), {"s": w.shop["a1"], "u": uid})
        w.h["o"] = {"Authorization": f"Bearer {security.issue_token(uid, 'shop')}"}
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=D)
    return w


def goods(x, kind, qty=None, code=200, who="d1", **kw):
    return send(x, who, "POST", "/trade/dealer/stock", {"kind": kind, "lines": [{"product_id": p, "qty": q} for p, q in (qty or {}).items()],
                                                        "client_key": key()} | kw, code)


def level(x, p=None):
    r = next(r for r in get(x, "d1", "/trade/dealer/stock")["products"] if r["id"] == (p or x.p))
    return {k: r[k] for k in ("store", "with_salesmen", "damaged", "ordered", "free")}


def shop_order(x, qty, code=201, k=None):
    return send(x, "o", "POST", "/shops/me/orders", {"client_key": k or key(), "lines": [{"product_id": p, "qty": q} for p, q in qty.items()]}, code)


def answer(x, oid, code=200, how="accept", **kw):
    return send(x, "d1", "POST", f"/trade/dealer/orders/{oid}/{how}", kw, code)


def bring(x, oid, qty=None, who="d1", code=200, **kw):
    root = "/trade/dealer" if who == "d1" else "/field/sr"
    lines = [{"product_id": p, "delivered_qty": q} for p, q in (qty or {}).items()]
    return send(x, who, "POST", f"{root}/orders/{oid}/deliver", {"lines": lines} | kw, code)


def visit(x, name="a1", **kw):
    begin(x)
    v = send(x, "s1", "POST", "/field/sr/visits", {"shop_id": x.shop[name], "lon": x.lon, "lat": x.lat})
    return send(x, "s1", "POST", f"/field/sr/visits/{v['id']}/end", kw)["order"]


def entry(x, name="a1", code=200, **kw):
    return send(x, "d1", "POST", f"/trade/dealer/shops/{x.shop[name]}/payment", kw, code)


def book(x, name="a1"):
    return get(x, "d1", f"/trade/dealer/shops/{x.shop[name]}/account")


def test_both_order_ways_wait_for_the_dealer_and_say_who_entered_them(x):
    own = shop_order(x, {x.p: 2})
    byman = visit(x, "a2", lines=[{"product_id": x.p, "qty": 3}], confirmed_how="verbal")
    assert (own["status"], byman["status"]) == ("requested", "requested")
    rows = {o["id"]: o for o in get(x, "d1", "/trade/dealer/orders")["orders"]}
    assert (rows[own["id"]]["channel"], rows[own["id"]]["confirmed_how"]) == ("shop_app", "app")
    assert (rows[byman["id"]]["channel"], rows[byman["id"]]["confirmed_how"], rows[byman["id"]]["salesman_id"]) == ("salesman", "verbal", x.sr[0])
    # the salesman sees the order the shop already sent
    shops = {s["id"]: s for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"]}
    assert [(o["order_no"], o["channel"], o["total"]) for o in shops[x.shop["a1"]]["orders"]] == [(own["order_no"], "shop_app", 200.0)]
    assert answer(x, byman["id"])["status"] == "placed"
    assert answer(x, byman["id"], 409)


def test_an_order_without_a_recorded_agreement_says_so(x):
    o = visit(x, lines=[{"product_id": x.p, "qty": 1}])
    assert next(r for r in get(x, "d1", "/trade/dealer/orders")["orders"] if r["id"] == o["id"])["confirmed_how"] is None


def test_the_dealer_writes_an_order_from_a_phone_call(x):
    k, body = key(), {"confirmed_how": "phone", "lines": [{"product_id": x.p, "qty": 4}]}
    path = f"/trade/dealer/shops/{x.shop['a1']}/orders"
    a, b = (send(x, "d1", "POST", path, body | {"client_key": k}, 201) for _ in range(2))
    assert a["id"] == b["id"] and a["status"] == "placed" and a["channel"] == "dealer"
    send(x, "d2", "POST", path, body | {"client_key": key()}, 404)
    send(x, "s1", "POST", path, body | {"client_key": key()}, 403)
    assert [s["name"] for s in get(x, "d1", "/trade/dealer/shops")] == ["a1", "a2", "a3", "b1"]


def test_the_shop_cancels_until_the_dealer_answers(x):
    a, b = shop_order(x, {x.p: 1}), shop_order(x, {x.p: 1})
    assert send(x, "o", "POST", f"/shops/me/orders/{a['id']}/cancel", None)["status"] == "cancelled"
    answer(x, b["id"])
    send(x, "o", "POST", f"/shops/me/orders/{b['id']}/cancel", None, 409)
    other = visit(x, "a2", lines=[{"product_id": x.p, "qty": 1}])
    send(x, "o", "POST", f"/shops/me/orders/{other['id']}/cancel", None, 404)


def test_two_deliveries_fill_one_order(x):
    o = shop_order(x, {x.p: 10, x.p2: 4})["id"]
    bring(x, o, code=409)
    answer(x, o)
    bring(x, o, {x.p: 6, x.p2: 4}, next_day=str(D - timedelta(days=1)), code=422)
    k = key()
    for _ in range(2):  # the phone sends it twice
        r = bring(x, o, {x.p: 6, x.p2: 4}, collected_amount=500, next_day=str(T), client_key=k)
    assert (r["status"], r["rest_open"], r["delivery_day"], len(r["trips"]), r["collected_amount"]) == ("part_delivered", True, str(T), 1, 500)
    rows = [q for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"] for q in s["orders"] if q["id"] == o]
    assert [(float(q["total"]), float(q["left_total"])) for q in rows] == [(1200, 400)]  # 4 of 10 pieces at 100 are still to come
    bring(x, o, {x.p: 5}, code=422)
    r = bring(x, o, collected_amount=300)
    assert (r["status"], r["rest_open"], r["collected_amount"]) == ("delivered", False, 800)
    assert {ln["product_id"]: ln["delivered_qty"] for ln in r["lines"]} == {x.p: 10, x.p2: 4}
    assert book(x)["owed"] == 10 * 100 + 4 * 50 - 800
    bring(x, o, code=409)


def test_an_unknown_amount_stays_unknown_after_a_second_trip(x):
    o = shop_order(x, {x.p: 2})["id"]
    answer(x, o)
    bring(x, o, {x.p: 1}, next_day=str(T))
    assert bring(x, o, collected_amount=100)["collected_amount"] is None
    assert (book(x)["owed"], book(x)["unknown"]) == (0, 1)


def test_a_failed_delivery_keeps_the_order_and_the_reason(x):
    o = shop_order(x, {x.p: 2})["id"]
    answer(x, o)
    r = answer(x, o, how="failed", reason="Shop was closed", next_day=str(T))
    assert (r["status"], r["delivery_day"], r["trips"][0]["outcome"], r["trips"][0]["reason"]) == ("placed", str(T), "failed", "Shop was closed")
    assert get(x, "o", "/shops/me/orders")[0]["events"][-1]["status"] == "failed"
    assert bring(x, o, collected_amount=200)["status"] == "delivered"


def test_the_rest_can_be_closed(x):
    o = shop_order(x, {x.p: 3})["id"]
    answer(x, o)
    answer(x, o, 409, how="close-rest", reason="no more stock")
    bring(x, o, {x.p: 0}, next_day=str(T), code=422)
    bring(x, o, {x.p: 1}, next_day=str(T), collected_amount=100)
    r = answer(x, o, how="close-rest", reason="no more stock")
    assert (r["status"], r["rest_open"]) == ("part_delivered", False)
    bring(x, o, code=409)


def test_stock_of_the_plan_example(x):
    """100 in the store, 30 to the salesman, 20 delivered, 1 damaged, the rest handed back."""
    goods(x, "receive", {x.p: 100})
    goods(x, "issue", {x.p: 30}, salesman_id=x.sr[0])
    assert level(x) == {"store": 70, "with_salesmen": 30, "damaged": 0, "ordered": 0, "free": 100}
    o = shop_order(x, {x.p: 21})["id"]
    answer(x, o)
    assert level(x)["free"] == 79
    begin(x)
    send(x, "s1", "POST", f"/field/sr/orders/{o}/deliver", {"collected_amount": 1500, "lines": [
        {"product_id": x.p, "delivered_qty": 20, "returned_qty": 1, "return_reason": "damaged"}]})
    assert level(x) == {"store": 70, "with_salesmen": 9, "damaged": 1, "ordered": 0, "free": 79}
    c = get(x, "s1", "/field/sr/closing")
    assert (c["cash"], c["stock"]) == (1500, [{"product_id": x.p, "name": "P", "qty": 9}])
    send(x, "s1", "POST", "/field/sr/closing", {"cash": 1500, "stock": [{"product_id": x.p, "qty": 8}]}, 422)  # a difference needs a reason
    send(x, "s1", "POST", "/field/sr/closing", {"cash": 1450, "stock": [{"product_id": x.p, "qty": 8}], "note": "bus fare, one lost"})
    [z] = get(x, "d1", "/trade/dealer/closings")
    assert (z["cash_expected"], z["cash_counted"], z["stock"][0]["expected"], z["stock"][0]["counted"]) == (1500, 1450, 9, 8)
    send(x, "d2", "POST", f"/trade/dealer/closings/{z['id']}/accept", {}, 404)
    send(x, "d1", "POST", f"/trade/dealer/closings/{z['id']}/accept", {})
    send(x, "d1", "POST", f"/trade/dealer/closings/{z['id']}/accept", {}, 409)
    assert level(x) == {"store": 78, "with_salesmen": 0, "damaged": 1, "ordered": 0, "free": 78}
    assert get(x, "d1", "/trade/cash")["cash_in"] == 1450
    clock(D, 13)
    assert get(x, "s1", "/field/sr/closing")["cash"] == 0  # the next day starts at zero


def test_a_closing_is_sent_again_when_the_stock_changed(x):
    goods(x, "receive", {x.p: 10})
    goods(x, "issue", {x.p: 5}, salesman_id=x.sr[0])
    send(x, "s1", "POST", "/field/sr/closing", {"cash": 0, "stock": [{"product_id": x.p, "qty": 5}]})
    goods(x, "issue", {x.p: 1}, salesman_id=x.sr[0])
    [z] = get(x, "d1", "/trade/dealer/closings")
    send(x, "d1", "POST", f"/trade/dealer/closings/{z['id']}/accept", {}, 409)
    send(x, "s1", "POST", "/field/sr/closing", {"cash": 0, "stock": [{"product_id": x.p, "qty": 6}]})
    assert len(get(x, "d1", "/trade/dealer/closings")) == 1
    send(x, "d1", "POST", f"/trade/dealer/closings/{z['id']}/accept", {})
    assert level(x)["store"] == 10


def test_nobody_sells_the_same_pieces_twice(x):
    goods(x, "receive", {x.p: 10})
    a, b = shop_order(x, {x.p: 7})["id"], shop_order(x, {x.p: 7})["id"]
    answer(x, a)
    assert "3 free, 7 ordered" in answer(x, b, 409)["detail"]
    assert answer(x, b, lines=[{"product_id": x.p, "qty": 3}], reason="only 3 left")["status"] == "placed"
    c = shop_order(x, {x.p: 5})["id"]
    answer(x, c, later=True)  # goods that come later
    assert level(x)["free"] == -5
    bring(x, a), bring(x, b)
    assert "0 in the store" in bring(x, c, code=409)["detail"]


def test_stock_entries_are_checked(x):
    goods(x, "issue", {x.p: 1}, salesman_id=x.sr[0], code=409)
    goods(x, "receive", {x.p: 5})
    goods(x, "issue", {x.p: 1}, code=422)
    goods(x, "issue", {x.p: 1}, salesman_id=x.sr[2], code=422)  # the other dealer's salesman
    goods(x, "receive", {x.p: 0}, code=422)
    goods(x, "receive", {999999999: 1}, code=422)
    goods(x, "receive", {x.p: 1}, salesman_id=x.sr[0], code=422)
    goods(x, "receive", {x.p: 1}, who="s1", code=403)
    assert cl.get("/trade/dealer/stock").status_code == 401
    k = key()
    goods(x, "receive", {x.p: 5}, client_key=k), goods(x, "receive", {x.p: 5}, client_key=k)
    assert level(x)["store"] == 10
    goods(x, "count", {x.p: 8, x.p2: 3}), goods(x, "damage", {x.p: 2}), goods(x, "write_off", {x.p: 1})
    assert level(x) == {"store": 6, "with_salesmen": 0, "damaged": 1, "ordered": 0, "free": 6} and level(x, x.p2)["store"] == 3
    assert [h["kind"] for h in get(x, "d1", f"/trade/dealer/stock/history?product_id={x.p}")] == ["write_off", "damage", "count", "receive", "receive"]
    assert all(r["store"] == 0 for r in get(x, "d2", "/trade/dealer/stock")["products"])


def test_the_khata_of_the_plan_example(x):
    """2,000 before + 3,000 delivered - 1,500 paid = 3,500; then an instalment, a mistake taken back, and an advance."""
    entry(x, due_added=2000)
    o = shop_order(x, {x.p: 30})["id"]
    answer(x, o)
    bring(x, o, collected_amount=0)
    assert entry(x, paid=1500, method="bkash")["owed"] == 3500
    assert entry(x, paid=500)["owed"] == 3000
    wrong = book(x)["entries"][0]
    assert (wrong["kind"], wrong["credit"], wrong["balance"]) == ("payment", 500, 3000)
    send(x, "d2", "POST", f"/trade/dealer/ledger/{wrong['id']}/reverse", {"note": "typing mistake"}, 404)
    assert send(x, "d1", "POST", f"/trade/dealer/ledger/{wrong['id']}/reverse", {"note": "typing mistake"})["owed"] == 3500
    send(x, "d1", "POST", f"/trade/dealer/ledger/{wrong['id']}/reverse", {"note": "typing mistake"}, 409)
    entry(x, paid=4000, code=422)
    assert entry(x, paid=4000, advance=True)["owed"] == -500
    b = book(x)
    assert b["owed"] == b["entries"][0]["balance"] == -500 and len(b["entries"]) == 6  # nothing was deleted
    mine = get(x, "o", "/shops/me/account")
    assert mine["owed"] == -500 and [e["id"] for e in mine["entries"]] == [e["id"] for e in b["entries"]]
    get(x, "d2", f"/trade/dealer/shops/{x.shop['a1']}/account", 404)
    get(x, "s1", "/shops/me/account", 403)


def test_a_salesman_hands_over_only_cash_of_his_own(x):
    entry(x, due_added=1000)
    for amount, how in ((300, "cash"), (200, "bkash")):
        begin(x)
        send(x, "s1", "POST", f"/field/sr/shops/{x.shop['a1']}/payment", {"paid": amount, "method": how})
    entry(x, paid=100)  # straight to the dealer
    c = get(x, "s1", "/field/sr/closing")
    assert (c["cash"], c["other"]) == (300, {"bkash": 200})


def test_the_dealer_decides_about_returned_goods(x):
    goods(x, "receive", {x.p: 10})
    o = shop_order(x, {x.p: 10})["id"]
    answer(x, o)
    bring(x, o, collected_amount=0)

    def ask(qty, code=201, **kw):
        return send(x, "o", "POST", "/shops/me/returns", {"product_id": x.p, "qty": qty, "reason": "damaged"} | kw, code)

    def decide(i, code=200, who="d1", **kw):
        return send(x, who, "POST", f"/trade/dealer/returns/{i}/decide", kw, code)
    ask(11, 422), ask(1, 422, reason="because")
    k = key()
    a = ask(3, client_key=k)["id"]
    assert ask(3, client_key=k)["id"] == a
    ask(8, 422)  # 3 are already asked for
    begin(x)
    b, c = ask(2)["id"], send(x, "s1", "POST", "/field/sr/returns", {"shop_id": x.shop["a1"], "product_id": x.p, "qty": 1, "reason": "no_demand"})["id"]
    assert level(x)["damaged"] == 0 and book(x)["owed"] == 1000  # asking changes nothing
    decide(a, 404, who="d2", approve=True)
    decide(a, approve=True, condition="damaged", credit=301, code=422)
    decide(a, approve=True, condition="damaged")
    decide(a, 409, approve=True)
    decide(b, 422, approve=False)
    decide(b, approve=False, note="It was opened")
    decide(c, approve=True, condition="good", decision="replace")
    assert level(x) == {"store": 1, "with_salesmen": 0, "damaged": 3, "ordered": 0, "free": 1}
    assert book(x)["owed"] == 700 and book(x)["entries"][0]["kind"] == "return"
    mine = {r["id"]: (r["status"], r["decision"], r["credit"]) for r in get(x, "o", "/shops/me/returns")["returns"]}
    assert mine == {a: ("approved", "credit", 300), b: ("rejected", None, None), c: ("approved", "replace", None)}


def test_the_salesman_delivers_only_to_shops_on_the_list(x):
    o = send(x, "d1", "POST", f"/trade/dealer/shops/{x.shop['b1']}/orders", {"client_key": key(), "confirmed_how": "phone",
                                                                             "lines": [{"product_id": x.p, "qty": 1}]}, 201)["id"]
    bring(x, o, who="s1", code=403)
    o = shop_order(x, {x.p: 2})["id"]
    answer(x, o)
    assert [(ln["qty"], ln["left"]) for ln in get(x, "s1", f"/field/sr/orders/{o}")["lines"]] == [(2, 2)]
    begin(x)
    send(x, "s1", "POST", f"/field/sr/orders/{o}/failed", {"reason": "Owner was away"})
    bring(x, o, who="s1", collected_amount=50, promised_day=str(T), method="nagad")
    assert (book(x)["owed"], book(x)["promised_day"]) == (150, str(T))
    get(x, "s2", f"/field/sr/orders/{o}", 409)  # no market today


def test_todays_page_counts_what_waits(x):
    shop_order(x, {x.p: 1})
    a = shop_order(x, {x.p: 1})["id"]
    answer(x, a)
    entry(x, due_added=500, promised_day=str(D))
    t = get(x, "d1", "/trade/dealer/today")
    assert t["orders"] == {"waiting": 1, "today": 0, "late": 0} and t["money"] == {"owed": 500, "due": 500, "due_shops": 1}
    assert t["plan_saved"] is False and t["stock"] == {"tracked": False, "low": []}
    assert [(m["shops"], m["visited"]) for m in t["salesmen"]] == [(2, 0), (0, 0)]
    clock(T, 9)
    assert get(x, "d1", "/trade/dealer/today")["orders"]["today"] == 1
    get(x, "s1", "/trade/dealer/today", 403)


# ---------- without internet ----------
def late(x, path, body, ago_h=0.0, code=200):
    """What the phone sends when the internet is back: the work, and how long it was kept."""
    r = cl.post(path, json=body, headers=x.h["s1"] | {"X-Ago-Seconds": str(int(ago_h * 3600))})
    assert r.status_code == code, r.text
    return r.json()


def walk(x, shop="a1", **kw):
    return {"client_key": key(), "shop_id": x.shop[shop], "lon": x.lon, "lat": x.lat, "lasted_s": 600, "confirmed_how": "verbal",
            "lines": [{"product_id": x.p, "qty": 2}]} | kw


def test_a_visit_kept_overnight_arrives_once_with_its_own_time(x):
    clock(T, 8)  # done yesterday at 17:00
    body = walk(x)
    assert [late(x, "/field/sr/offline-visit", body, 15)["saved"] for _ in range(2)] == ["now", "before"]
    [o] = get(x, "d1", "/trade/dealer/orders")["orders"]
    assert (o["order_day"], o["delivery_day"], o["status"], o["ordered_total_value"]) == (str(D), str(T + timedelta(days=1)), "requested", 200)
    with x.eng.connect() as c:
        v = c.execute(text("""select (visit_ts at time zone 'Asia/Dhaka')::text a, (left_at at time zone 'Asia/Dhaka')::text b, productive from visits
                              where company_id = :c"""), {"c": x.cid}).one()
    assert (v.a, v.b, v.productive) == (f"{D} 16:50:00", f"{D} 17:00:00", True)
    late(x, "/field/sr/offline-visit", walk(x), 49, 422)
    late(x, "/field/sr/offline-visit", walk(x, "b1"), 15, 403)  # not on that day's list


def test_a_visit_that_lost_the_internet_before_its_end(x):
    begin(x)
    v = send(x, "s1", "POST", "/field/sr/visits", {"shop_id": x.shop["a1"], "lon": x.lon, "lat": x.lat})["id"]
    late(x, "/field/sr/offline-visit", walk(x, visit_id=v))
    assert late(x, "/field/sr/offline-visit", walk(x, visit_id=v))["saved"] == "before"  # another key, but the visit has ended
    assert len(get(x, "d1", "/trade/dealer/orders")["orders"]) == 1
    late(x, "/field/sr/offline-visit", walk(x, visit_id=0), code=404)


def test_money_kept_overnight_counts_in_the_next_hand_over(x):
    entry(x, due_added=1000)
    clock(D, 18)
    send(x, "s1", "POST", "/field/sr/closing", {"cash": 0, "stock": []})
    send(x, "d1", "POST", f"/trade/dealer/closings/{get(x, 'd1', '/trade/dealer/closings')[0]['id']}/accept", {})
    clock(T, 8)
    body = {"paid": 300, "client_key": key()}
    path = f"/field/sr/shops/{x.shop['a1']}/payment"
    late(x, path, body, 0, 409)  # no market today, and the phone does not say it is from yesterday
    late(x, path, body, 16), late(x, path, body, 16)
    assert (get(x, "s1", "/field/sr/closing")["cash"], book(x)["owed"]) == (300, 700)


def test_a_problem_on_the_way_reaches_the_dealer(x):
    send(x, "s1", "POST", "/field/sr/problem", {"what": "other", "note": " "}, 422)
    send(x, "s1", "POST", "/field/sr/problem", {"what": "vehicle", "note": "Flat tyre"}, 201)
    [p] = get(x, "d1", "/trade/dealer/today")["problems"]
    assert (p["salesman"], p["what"], p["note"]) == ("S1", "vehicle", "Flat tyre")
    assert get(x, "d2", "/trade/dealer/today")["problems"] == []
    send(x, "d1", "POST", "/field/sr/problem", {"what": "vehicle"}, 403)


# ---------- a shop whose owner has no smartphone ----------
def test_the_salesman_signs_up_a_shop(x):
    import json

    from app.erp_config import get_erp_config
    cfg, png = get_erp_config(), b"\x89PNG\r\n\x1a\n" + b"0" * 64
    body = {"shop_name": "Bashir Store", "owner_name": "Bashir", "phone": "01712345678", "address": "Main road, bazar", "shop_type": cfg["shop_types"].value[0],
            "lon": x.lon, "lat": x.lat, "accuracy_m": 12, "checklist": dict.fromkeys(cfg["verify_checklist"].value, True)}

    def register(who="s1", code=201, photos=1, **kw):
        r = cl.post("/shops/tasks/new", data={"data": json.dumps(body | kw)}, files=[("photos", ("a.png", png, "image/png"))] * photos, headers=x.h[who])
        assert r.status_code == code, r.text
        return r.json()
    register(phone="123", code=422), register(checklist={}, code=422), register("d1", 403)
    app = register()["application_id"]
    assert "already waits" in register(code=409)["detail"]
    a = get(x, "d1", f"/shops/applications/{app}")
    assert (a["status"], a["salesman"], len(a["visits"]), a["visits"][0]["distance_m"]) == ("visited", "S1", 1, 0)
    route = next(r["id"] for r in a["routes"])
    shop = send(x, "d1", "POST", f"/shops/applications/{app}/decide", {"decision": "approve", "route_id": route, "reason": "a new shop"})["shop_id"]
    assert shop in {s["id"] for s in get(x, "d1", "/trade/dealer/shops")}
