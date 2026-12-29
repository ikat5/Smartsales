# ruff: noqa: F811  (fixtures of other test files)
"""The full workflow on the server: orders, part deliveries, collected returns, part receipts, and their amounts in taka."""
from datetime import timedelta

import pytest
from sqlalchemy import text

from tests.test_day_plan_api import D, _clock, begin, cl, clock, get, plan, send, w  # noqa: F401
from tests.test_distribution_flow import T, answer, book, bring, entry, goods, key, level, shop_order, visit, x  # noqa: F401


def order(x, oid, who="d1"):  # noqa: F811
    return get(x, who, f"/trade/dealer/orders/{oid}")


def ret(x, rid):  # noqa: F811
    return next(r for r in get(x, "d1", "/trade/dealer/returns") if r["id"] == rid)


def to_salesman(x, n):  # noqa: F811
    goods(x, "count", {x.p: 100})
    goods(x, "issue", {x.p: n}, salesman_id=x.sr[0])
    begin(x)


@pytest.fixture
def twenty(x):  # noqa: F811
    """20 pieces at ৳100 ordered by the shop, accepted, 30 pieces with the salesman."""
    to_salesman(x, 30)
    o = shop_order(x, {x.p: 20})["id"]
    answer(x, o)
    return o


# ---------- J1: a part delivery ----------
def test_what_is_not_delivered_stays_pending_for_everybody(x, twenty):
    k = key()
    for _ in range(2):  # sent twice, counts once
        bring(x, twenty, {x.p: 15}, who="s1", collected_amount=1000, client_key=k)
    o = order(x, twenty)
    assert (o["status"], o["rest_open"], o["delivered_total_value"], o["pending_qty"], o["pending_total_value"]) == ("part_delivered", True, 1500, 5, 500)
    mine = get(x, "o", "/shops/me/orders")[0]
    assert (mine["delivered_total"], mine["pending_qty"], mine["pending_total_value"], mine["total"]) == (1500, 5, 500, 2000)
    seen = [q for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"] for q in s["orders"] if q["id"] == twenty]
    assert float(seen[0]["left_total"]) == 500
    assert level(x) == {"store": 70, "with_salesmen": 15, "damaged": 0, "ordered": 5, "free": 80}
    assert book(x)["owed"] == 500
    bring(x, twenty, who="s1", collected_amount=0)
    assert (order(x, twenty)["status"], order(x, twenty)["pending_qty"]) == ("delivered", 0)


def test_the_rest_is_closed_only_on_purpose(x, twenty):
    bring(x, twenty, {x.p: 15}, close_rest=True, next_day=str(T), code=422)
    bring(x, twenty, {x.p: 0}, code=422)  # nothing delivered is a failed delivery
    bring(x, twenty, {x.p: 15}, close_rest=True)
    o = order(x, twenty)
    assert (o["rest_open"], o["pending_qty"], o["cancelled_qty"], o["cancelled_total_value"]) == (False, 0, 5, 500)


def test_a_salesman_cannot_bring_more_than_he_has(x):
    to_salesman(x, 10)
    o = shop_order(x, {x.p: 20})["id"]
    answer(x, o)
    bring(x, o, who="s1", code=409)
    assert order(x, o)["delivered_qty"] == 0 and level(x)["with_salesmen"] == 10


# ---------- J2: returns ----------
def test_a_return_goes_over_the_salesman_to_the_store(x, twenty):
    bring(x, twenty, who="s1", collected_amount=2000)
    send(x, "o", "POST", "/shops/me/returns", {"product_id": x.p, "qty": 4, "reason": "damaged"}, 201)
    rid = get(x, "d1", "/trade/dealer/returns")[0]["id"]
    assert (ret(x, rid)["paid"], ret(x, rid)["amount"]) == ("yes", 400)
    assert [r["id"] for r in get(x, "s1", f"/field/sr/shops/{x.shop['a1']}/returns")] == [rid]
    before = level(x)
    for _ in range(2):
        send(x, "s1", "POST", f"/field/sr/returns/{rid}/collect", None)
    assert level(x) == before  # not the dealer's stock, and nobody can sell it
    assert ret(x, rid)["salesman"] and ret(x, rid)["collected_at"] and ret(x, rid)["handed_at"] is None
    assert get(x, "o", "/shops/me/returns")["returns"][0]["collected_at"] is not None
    send(x, "d1", "POST", f"/trade/dealer/returns/{rid}/decide", {"approve": True, "condition": "good"})
    assert level(x)["store"] == before["store"] + 4
    assert ret(x, rid)["handed_at"] and book(x)["owed"] == -400  # paid goods came back: a credit
    send(x, "d1", "POST", f"/trade/dealer/returns/{rid}/decide", {"approve": True, "condition": "good"}, 409)
    send(x, "s1", "POST", f"/field/sr/returns/{rid}/collect", None)  # an old repeat of the phone
    assert level(x)["store"] == before["store"] + 4


def test_a_rejected_return_goes_back_and_says_why(x, twenty):
    bring(x, twenty, who="s1")
    rid = send(x, "s1", "POST", "/field/sr/returns", {"shop_id": x.shop["a1"], "product_id": x.p, "qty": 2, "reason": "damaged", "collected": True})["id"]
    before = level(x)
    send(x, "d1", "POST", f"/trade/dealer/returns/{rid}/decide", {"approve": False}, 422)
    send(x, "d1", "POST", f"/trade/dealer/returns/{rid}/decide", {"approve": False, "note": "Used by the shop"})
    assert (ret(x, rid)["status"], ret(x, rid)["decision_note"], level(x)) == ("rejected", "Used by the shop", before)
    with x.eng.connect() as c:
        held = c.execute(text("select sum(case when dst = 'sr_ret' then qty when src = 'sr_ret' then -qty else 0 end) from stock_moves where return_id = :r"), {"r": rid}).scalar()
    assert held == 0


def test_only_the_own_salesman_with_the_shop_on_his_list_collects(x, twenty):
    bring(x, twenty, who="s1")
    rid = send(x, "s1", "POST", "/field/sr/returns", {"shop_id": x.shop["a1"], "product_id": x.p, "qty": 2, "reason": "damaged"})["id"]
    send(x, "d1", "POST", f"/field/sr/returns/{rid}/collect", None, 403)
    send(x, "s1", "POST", "/field/sr/returns/999999999/collect", None, 404)
    assert cl.post(f"/field/sr/returns/{rid}/collect").status_code == 401


# ---------- J3: a new day, a cancel ----------
def test_the_dealer_moves_the_day_and_the_shop_sees_it(x, twenty):
    path = f"/trade/dealer/orders/{twenty}/delivery-day"
    send(x, "d1", "POST", path, {"day": str(D - timedelta(days=1))}, 422)
    send(x, "d2", "POST", path, {"day": str(T)}, 404)
    send(x, "s1", "POST", path, {"day": str(T)}, 403)
    old = order(x, twenty)["delivery_day"]
    new = str(D + timedelta(days=5))
    o = send(x, "d1", "POST", path, {"day": new, "reason": "The van is full"})
    assert o["delivery_day"] == new and o["events"][-1]["detail"] == {"from": old, "to": new}
    assert get(x, "o", "/shops/me/orders")[0]["events"][-1] | {"ts": 0} == {"ts": 0, "status": "moved", "actor_role": "dealer", "reason": "The van is full"}


def test_a_cancel_frees_the_stock_and_touches_no_money(x, twenty):
    path = f"/trade/dealer/orders/{twenty}/cancel"
    assert level(x)["ordered"] == 20
    send(x, "d1", "POST", path, {"reason": ""}, 422)
    send(x, "d2", "POST", path, {"reason": "no more"}, 404)
    o = send(x, "d1", "POST", path, {"reason": "The shop closed"})
    assert (o["status"], o["events"][-1]["reason"], o["cancelled_total_value"]) == ("cancelled", "The shop closed", 2000)
    assert (level(x)["ordered"], level(x)["store"], book(x)["entries"]) == (0, 70, [])
    send(x, "d1", "POST", path, {"reason": "again"}, 409)


def test_an_order_with_delivered_goods_is_not_cancelled(x, twenty):
    bring(x, twenty, {x.p: 1}, who="s1")
    send(x, "d1", "POST", f"/trade/dealer/orders/{twenty}/cancel", {"reason": "too late"}, 409)
    wait = shop_order(x, {x.p: 1})["id"]
    send(x, "d1", "POST", f"/trade/dealer/orders/{wait}/cancel", {"reason": "not answered"}, 409)


# ---------- J4: the company's goods in parts ----------
@pytest.fixture
def bought(x):  # noqa: F811
    """10 cartons of 10 pieces asked, approved and sent; the store holds 5 pieces."""
    with x.eng.begin() as c:
        c.execute(text("update products set case_size = 10 where id = :p"), {"p": x.p})
    goods(x, "count", {x.p: 5})
    o = send(x, "d1", "POST", "/trade/dealer/company-orders", {"lines": [{"product_id": x.p, "cartons": 10}], "client_key": key()}, 201)["id"]
    send(x, "boss", "POST", f"/trade/company-orders/{o}/decide", {"lines": [{"product_id": x.p, "cartons": 10}], "expected_day": str(D - timedelta(days=1))}, 422)
    send(x, "boss", "POST", f"/trade/company-orders/{o}/decide", {"lines": [{"product_id": x.p, "cartons": 10}], "expected_day": str(D)})
    send(x, "boss", "POST", f"/trade/company-orders/{o}/send", {"day": str(D)})
    return o


def mine(x):  # noqa: F811
    return get(x, "d1", "/trade/dealer/company-orders")[0]


def receive(x, qty, code=200, **kw):  # noqa: F811
    return send(x, "d1", "POST", f"/trade/dealer/receipts/{D}", {"lines": [{"product_id": x.p, "qty": qty}]} | kw, code)


def test_the_company_side_sees_parts_until_all_is_here(x, bought):
    assert (mine(x)["expected_day"], mine(x)["remaining_total"], mine(x)["complete"], level(x)["store"]) == (str(D), 10_000, False, 5)
    k = key()
    receive(x, 60, 422, more=True)  # no key
    receive(x, 101, 422, more=True, client_key=key())
    for _ in range(2):
        receive(x, 60, more=True, client_key=k)
    assert level(x)["store"] == 65
    ln = mine(x)["lines"][0]
    assert (ln["received"], ln["remaining"], ln["received_amount"], ln["remaining_amount"]) == (60, 40, 6000, 4000)
    [w1] = get(x, "d1", "/trade/dealer/receipts")
    assert (w1["lines"][0]["received"], w1["lines"][0]["remaining"], w1["lines"][0]["remaining_amount"]) == (60, 40, 4000)
    receive(x, 41, 422, more=True, client_key=key())
    receive(x, 40, more=True, client_key=key())  # the last part closes the day by itself
    assert get(x, "d1", "/trade/dealer/receipts") == [] and level(x)["store"] == 105
    assert (mine(x)["complete"], mine(x)["remaining_total"], mine(x)["received_total"]) == (True, 0, 10_000)
    receive(x, 1, 409)


def test_the_last_part_may_be_short_with_a_reason(x, bought):
    receive(x, 60, more=True, client_key=key())
    receive(x, 30, 422)
    receive(x, 30, note="10 pieces are missing")
    assert level(x)["store"] == 95
    [r] = [r for r in get(x, "boss", "/trade/receipts") if r["day"] == str(D)]
    assert (r["lines"][0]["sent"], r["lines"][0]["got"], r["differs"]) == (100, 90, True)
    assert (mine(x)["lines"][0]["received"], mine(x)["lines"][0]["remaining"]) == (90, 0)


def test_the_board_counts_demand_and_goods_on_the_way(x, bought):
    o = shop_order(x, {x.p: 30})["id"]
    p = next(p for p in get(x, "d1", "/trade/dealer/board")["products"] if p["id"] == x.p)
    assert (p["ordered"], p["waiting_answer"], p["free"], p["coming"], p["suggested"], p["state"]) == (30, 30, -25, 100, 0, "coming")
    assert (p["ordered_amount"], p["coming_amount"], p["store_amount"]) == (3000, 10_000, 500)
    answer(x, o, later=True)
    p = next(p for p in get(x, "d1", "/trade/dealer/board")["products"] if p["id"] == x.p)
    assert (p["ordered"], p["waiting_answer"], p["free"]) == (30, 0, -25)
    send(x, "s1", "GET", "/trade/dealer/board", None, 403)


# ---------- J5: amounts ----------
def test_a_new_price_leaves_the_old_order_and_its_due_alone(x, twenty):
    with x.eng.begin() as c:
        c.execute(text("update products set ptr = 130 where id = :p"), {"p": x.p})
    new = shop_order(x, {x.p: 1})
    assert (order(x, twenty)["ordered_total_value"], new["total"]) == (2000, 130)
    bring(x, twenty, who="s1", collected_amount=0)
    assert book(x)["owed"] == 2000
    [inv] = get(x, "d1", f"/trade/dealer/orders/{twenty}/invoices")["invoices"]
    assert inv["total"] == 2000


def test_a_payment_lowers_the_due_once_for_shop_salesman_and_dealer(x, twenty):
    bring(x, twenty, {x.p: 10}, who="s1", collected_amount=0)
    k = key()
    for _ in range(2):
        r = send(x, "s1", "POST", f"/field/sr/shops/{x.shop['a1']}/payment", {"paid": 600, "client_key": k})
    assert r["owed"] == 400 == book(x)["owed"] == get(x, "o", "/shops/me/account")["owed"]
    assert get(x, "s1", "/field/sr/closing")["cash"] == 600


def test_stock_values(x):
    to_salesman(x, 30)
    s = get(x, "d1", "/trade/dealer/stock")
    p = next(p for p in s["products"] if p["id"] == x.p)
    assert (p["store_amount"], p["with_salesmen_amount"]) == (7000, 3000)
    man = next(m for m in s["salesmen"] if m["id"] == x.sr[0])
    assert man["stock"][0]["amount"] == 3000
