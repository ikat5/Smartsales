"""Scenarios A to J of the distribution workflow, end to end over the web addresses, and the money rules that need several sides at once.

D (return over the salesman), F (part receipts), H (no internet), I (emergency) and J (new month) have their own tests:
test_workflow_goods.py, test_distribution_flow.py, test_emergencies.py and test_workflow_days.py."""
# ruff: noqa: F811  (fixtures of other test files)
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import text

from tests.test_day_plan_api import D, _clock, begin, cl, clock, get, names, plan, send, w  # noqa: F401
from tests.test_distribution_flow import T, answer, book, bring, entry, goods, key, level, shop_order, visit, x  # noqa: F401
from tests.test_workflow_days import accept, count, give, hand_in
from tests.test_workflow_goods import order, to_salesman, twenty  # noqa: F401


def at_once(x, n, who, path, body):
    """The same address called n times at the same moment; returns the status codes."""
    with ThreadPoolExecutor(n) as pool:
        return sorted(r.status_code for r in pool.map(lambda i: cl.post(path, headers=x.h[who], json=body(i)), range(n)))


def sides(x, oid):
    """One order as the dealer, the shop and the salesman see it."""
    d = order(x, oid)
    o = next(o for o in get(x, "o", "/shops/me/orders") if o["id"] == oid)
    s = next(o for o in get(x, "s1", "/field/sr/day-orders") if o["id"] == oid)
    return [(float(d["ordered_total_value"]), float(d["delivered_total_value"]), d["pending_qty"], float(d["pending_total_value"]))] + [
        (float(r["total"]), float(r["delivered_total"]), r["pending_qty"], float(r["pending_total_value"])) for r in (o, s)]


def test_a_shop_order_has_the_same_amounts_on_every_side(x):
    goods(x, "count", {x.p: 100, x.p2: 100})
    oid = shop_order(x, {x.p: 12, x.p2: 7})["id"]  # 12 x 100 + 7 x 50
    assert sides(x, oid) == [(1550, 0, 19, 1550)] * 3
    answer(x, oid)
    goods(x, "issue", {x.p: 12, x.p2: 7}, salesman_id=x.sr[0])
    begin(x)
    bring(x, oid, {x.p: 12, x.p2: 3}, who="s1", collected_amount=350)
    assert sides(x, oid) == [(1550, 1350, 4, 200)] * 3
    assert book(x)["owed"] == 1000 == get(x, "o", "/shops/me/account")["owed"]
    [inv] = get(x, "d1", f"/trade/dealer/orders/{oid}/invoices")["invoices"]
    assert inv["total"] == 1350


def test_b_an_order_written_at_the_shop_reaches_the_shop_and_the_dealer(x):
    got = visit(x, "a1", lines=[{"product_id": x.p, "qty": 5}], confirmed_how="verbal")
    o = order(x, got["id"])
    assert (o["channel"], o["ordered_total_value"]) == ("salesman", 500)
    mine = next(r for r in get(x, "o", "/shops/me/orders") if r["id"] == got["id"])
    assert (mine["own"], mine["total"]) == (False, 500)


def test_c_goods_are_counted_once_from_the_company_to_the_shop(x):
    goods(x, "receive", {x.p: 100})
    oid = shop_order(x, {x.p: 10})["id"]
    answer(x, oid)
    begin(x)
    give(x, 30)
    count(x, 30)
    assert (level(x)["store"], level(x)["with_salesmen"]) == (70, 30)
    bring(x, oid, who="s1", collected_amount=0)
    now = level(x)
    assert (now["store"], now["with_salesmen"], now["ordered"]) == (70, 20, 0)  # the store does not go down a second time
    with x.eng.connect() as c:
        moved = c.execute(text("select kind, sum(qty)::int from stock_moves where dealer_id = :d and product_id = :p group by 1"), {"d": x.d1, "p": x.p})
        assert dict(tuple(r) for r in moved)["deliver"] == 10


def test_e_a_payment_and_its_hand_in_are_one_income(x):
    to_salesman(x, 30)
    oid = shop_order(x, {x.p: 10})["id"]
    answer(x, oid)
    bring(x, oid, who="s1", collected_amount=600)
    assert book(x)["owed"] == 400

    def cash():
        b = get(x, "d1", "/trade/dealer/cash-book")
        return b["totals"]["received"], b["totals"]["handed_over"], sum(m["cash"] for m in b["with_salesmen"]), sum(e["cash"] for e in b["entries"])
    assert cash() == (600, 0, 600, 600)
    hand_in(x, 600, 20, missed=[{"shop_id": x.shop[n], "reason": "no_time"} for n in ("a1", "a2")])
    accept(x)
    assert cash() == (600, 600, 0, 600)  # who holds the cash changed, not the income
    assert book(x)["owed"] == 400


def test_g_the_published_route_reaches_the_salesmen_and_leaves_history(x):
    clock(D, 22)
    send(x, "d1", "POST", "/trade/dealer/days-off", {"day": str(T), "salesman_id": x.sr[1], "name": "Family"}, 201)
    plan(x, (x.sr[1], "B", ["b1"]), code=409, early=None)
    assert plan(x, (x.sr[0], "A", ["a1", "a3"]), early=None)["status"] == "confirmed"
    p = get(x, "d1", f"/trade/dealer/day-plan?day={T}")
    assert sorted(names(p, x.sr[0])) == ["a1", "a3"] and "a2" in {s["name"] for s in p["rest"]}  # uncovered shops stay in sight
    assert sorted(names(get(x, "d1", f"/trade/dealer/day-plan?day={D}"), x.sr[0])) == ["a1", "a2"]  # today is untouched
    clock(T, 9)
    assert sorted(s["name"] for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"]) == ["a1", "a3"]


# ---------- several people at the same moment ----------
def test_the_same_payment_sent_five_times_at_once_counts_once(x, twenty):
    bring(x, twenty, who="s1", collected_amount=0)
    k = key()
    at_once(x, 5, "s1", f"/field/sr/shops/{x.shop['a1']}/payment", lambda i: {"paid": 600, "client_key": k})
    assert book(x)["owed"] == 1400


def test_the_same_delivery_sent_at_once_counts_once(x, twenty):
    k = key()
    at_once(x, 4, "s1", f"/field/sr/orders/{twenty}/deliver", lambda i: {"lines": [{"product_id": x.p, "delivered_qty": 15}], "collected_amount": 0, "client_key": k})
    assert (order(x, twenty)["delivered_qty"], level(x)["with_salesmen"], book(x)["owed"]) == (15, 15, 1500)


def test_stock_never_goes_below_zero_when_many_take_at_once(x):
    goods(x, "count", {x.p: 50})
    codes = at_once(x, 5, "d1", "/trade/dealer/stock",
                    lambda i: {"kind": "issue", "salesman_id": x.sr[i % 2], "lines": [{"product_id": x.p, "qty": 20}], "client_key": key()})
    assert codes == [200, 200, 409, 409, 409]
    assert (level(x)["store"], level(x)["with_salesmen"]) == (10, 40)


# ---------- another dealer ----------
@pytest.mark.parametrize("path", ["board", "shop-accounts", "cash-book", "performance", "orders", "returns", "live", "morning"])
def test_another_dealer_sees_nothing_of_it(x, twenty, path):
    bring(x, twenty, {x.p: 5}, who="s1", collected_amount=100)
    r = get(x, "d2", f"/trade/dealer/{path}")
    seen = str(r)
    assert "'a1'" not in seen and "'S1'" not in seen
    if path == "board":
        assert all(not p["ordered"] and not p["store"] for p in r["products"])
    if path == "cash-book":
        assert r["totals"]["received"] == 0 and r["entries"] == []


def test_another_dealer_cannot_touch_it(x, twenty):
    shop = x.shop["a1"]
    for method, path, body in (("GET", f"/trade/dealer/orders/{twenty}", None), ("POST", f"/trade/dealer/orders/{twenty}/cancel", {"reason": "not mine"}),
                               ("POST", f"/trade/dealer/orders/{twenty}/delivery-day", {"day": str(T), "reason": "not mine"}), ("GET", f"/trade/dealer/shops/{shop}/history", None),
                               ("GET", f"/trade/dealer/live/{x.sr[0]}", None), ("POST", f"/trade/dealer/shops/{shop}/payment", {"paid": 5, "client_key": key()}),
                               ("POST", f"/trade/dealer/salesmen/{x.sr[0]}/end-day", {"day": str(D), "reason": "not mine"})):
        send(x, "d2", method, path, body, 404)
    assert order(x, twenty)["status"] == "placed"
