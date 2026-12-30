"""Data collection behind the orders: the frozen copy, the outbox, the daily totals. The scenarios of the request, on the real endpoints."""
import json
from datetime import datetime, time, timedelta

from sqlalchemy import text

from app.clock import DHAKA
from app.collect import events, explore, facts, worker
from tests.test_day_plan_api import D, _clock, cl, send, w  # noqa: F401  (fixtures and helpers of the same small company)
from tests.test_distribution_flow import answer, bring, goods, key, shop_order, visit, x  # noqa: F401



def hour(h):
    return datetime.combine(D, time(h), tzinfo=DHAKA)


LATER = hour(23) + timedelta(days=30)


def rows(x, sql, **p):  # noqa: F811
    with x.eng.connect() as c:
        return [dict(r) for r in c.execute(text(sql), {"c": x.cid} | p).mappings()]


def run(x, at=None):  # noqa: F811
    n = 0
    while k := worker.run_batch(at or LATER, x.cid):
        n += k
    return n


def lines(x, oid):  # noqa: F811
    return {r["product_id"]: r for r in rows(x, facts.LINES + " and h.order_id = :o", o=oid)}


def numbers(r):
    return {k: r[k] for k in ("ordered", "approved", "delivered", "refused", "cancelled", "open_qty")}


def daily(x, p=None):  # noqa: F811
    return {str(r["day"]): r for r in rows(x, "select * from shop_product_daily where company_id = :c and product_id = :p order by day", p=p or x.p)}


def test_1_and_3_a_shop_owner_orders_several_products(x):  # noqa: F811
    o = shop_order(x, {x.p: 5, x.p2: 3})["id"]
    head = rows(x, "select * from order_snapshots where order_id = :o", o=o)[0]
    assert (head["shop_id"], head["channel"], head["late"], head["order_day"], head["salesman_id"]) == (x.shop["a1"], "shop_app", False, D, None)
    assert head["placed_at"] is not None and head["upazila_id"] and head["dealer_id"] and head["lon"] is not None
    got = lines(x, o)
    assert {p: (r["ordered"], float(r["unit_price"]), r["sku"]) for p, r in got.items()}[x.p2] == (3, 50.0, "Q")
    assert numbers(got[x.p]) == dict(ordered=5, approved=None, delivered=0, refused=0, cancelled=0, open_qty=5)
    e = rows(x, "select status, kind, order_id from data_events where company_id = :c")
    assert e == [dict(status="waiting", kind="requested", order_id=o)]  # stored with the order, worked off later
    assert run(x) == 1
    e = rows(x, "select status, tries, steps, error from data_events where company_id = :c")[0]
    assert (e["status"], e["tries"], e["error"], e["steps"]["snapshot"], e["steps"]["totals"]) == ("done", 1, None, True, True)
    assert daily(x)[str(D)]["ordered_qty"] == 5 and float(daily(x)[str(D)]["ordered_value"]) == 500


def test_2_a_salesman_orders_during_a_visit(x):  # noqa: F811
    o = visit(x, "a2", lines=[{"product_id": x.p, "qty": 3}, {"product_id": x.p2, "qty": 2, "refused": True}])["id"]
    head = rows(x, "select * from order_snapshots where order_id = :o", o=o)[0]
    assert (head["channel"], head["salesman_id"]) == ("salesman", x.sr[0])
    assert (round(head["order_lon"], 4), round(head["order_lat"], 4)) == (round(x.lon, 4), round(x.lat, 4))
    assert list(lines(x, o)) == [x.p]
    assert run(x) == 1


def test_4_a_later_price_does_not_touch_the_old_order(x):  # noqa: F811
    o = shop_order(x, {x.p: 5})["id"]
    run(x)
    before = lines(x, o)[x.p]
    with x.eng.begin() as c:
        c.execute(text("update products set name = 'New name', ptr = 999, mrp = 1200, category = 'other' where id = :p"), {"p": x.p})
        c.execute(text("update shops set name = 'New shop', tier = 'D' where id = :s"), {"s": x.shop["a1"]})
    answer(x, o)
    run(x)
    after = lines(x, o)[x.p]
    for k in ("product", "unit_price", "list_price", "mrp", "category", "shop_name", "shop_tier"):
        assert after[k] == before[k], k
    assert after["approved"] == 5 and float(after["unit_price"]) == 100


def test_5_the_dealer_changes_the_order_and_the_first_quantity_stays(x):  # noqa: F811
    o = shop_order(x, {x.p: 10, x.p2: 4})["id"]
    answer(x, o, lines=[{"product_id": x.p, "qty": 6}, {"product_id": x.p2, "qty": 0}], reason="Not enough goods")
    got = lines(x, o)
    assert numbers(got[x.p]) == dict(ordered=10, approved=6, delivered=0, refused=0, cancelled=4, open_qty=6)
    assert numbers(got[x.p2]) == dict(ordered=4, approved=0, delivered=0, refused=0, cancelled=4, open_qty=0)
    run(x)
    assert (daily(x)[str(D)]["ordered_qty"], daily(x)[str(D)]["cancelled_qty"]) == (10, 4)


def test_5b_an_order_from_before_the_collection_gets_its_first_quantity_back(x):  # noqa: F811
    o = shop_order(x, {x.p: 10, x.p2: 4})["id"]
    answer(x, o, lines=[{"product_id": x.p, "qty": 6}, {"product_id": x.p2, "qty": 0}], reason="Not enough goods")
    with x.eng.begin() as c:  # as if it was placed before migration 0022
        for t in ("order_snapshots", "order_line_snapshots", "data_events"):
            c.execute(text(f"delete from {t} where company_id = :c"), {"c": x.cid})
    while worker.sweep(LATER):
        pass
    run(x)
    got = lines(x, o)
    assert {p: r["ordered"] for p, r in got.items()} == {x.p: 10, x.p2: 4}
    assert got[x.p]["late"] and got[x.p2]["unit_price"] is None  # the price of a removed line is not known, so it stays empty
    assert worker.sweep(LATER) == 0


def test_6_a_cancelled_order_is_kept_and_counted_on_its_day(x):  # noqa: F811
    o = shop_order(x, {x.p: 5})["id"]
    send(x, "o", "POST", f"/shops/me/orders/{o}/cancel", None)
    assert numbers(lines(x, o)[x.p]) == dict(ordered=5, approved=0, delivered=0, refused=0, cancelled=5, open_qty=0)
    run(x)
    d = daily(x)[str(D)]
    assert (d["ordered_qty"], d["cancelled_qty"], d["delivered_qty"]) == (5, 5, 0)


def test_7_and_8_a_part_and_then_the_rest(x):  # noqa: F811
    o = shop_order(x, {x.p: 10})["id"]
    answer(x, o)
    bring(x, o, {x.p: 6}, next_day=str(D + timedelta(days=1)))
    assert numbers(lines(x, o)[x.p]) == dict(ordered=10, approved=10, delivered=6, refused=0, cancelled=0, open_qty=4)
    run(x)
    assert daily(x)[str(D)]["delivered_qty"] == 6
    bring(x, o)
    assert numbers(lines(x, o)[x.p]) == dict(ordered=10, approved=10, delivered=10, refused=0, cancelled=0, open_qty=0)
    run(x)
    d = daily(x)[str(D)]
    assert (d["ordered_qty"], d["delivered_qty"], float(d["delivered_value"]), d["cancelled_qty"]) == (10, 10, 1000, 0)


def test_7b_goods_refused_at_the_door_and_a_rest_that_never_comes(x):  # noqa: F811
    o = shop_order(x, {x.p: 10})["id"]
    answer(x, o)
    send(x, "d1", "POST", f"/trade/dealer/orders/{o}/deliver", {"lines": [{"product_id": x.p, "delivered_qty": 5, "returned_qty": 2, "return_reason": "damaged"}], "close_rest": True})
    r = lines(x, o)[x.p]
    assert numbers(r) == dict(ordered=10, approved=10, delivered=5, refused=2, cancelled=3, open_qty=0) and r["dispatched"] == 7
    run(x)
    d = daily(x)[str(D)]
    assert (d["delivered_qty"], d["refused_qty"], d["cancelled_qty"], d["returned_qty"]) == (5, 2, 3, 0)  # not counted twice through `returns`


def test_9_a_return_after_the_delivery(x):  # noqa: F811
    goods(x, "receive", {x.p: 50})
    o = shop_order(x, {x.p: 10})["id"]
    answer(x, o)
    bring(x, o)
    r = send(x, "o", "POST", "/shops/me/returns", {"product_id": x.p, "qty": 3, "reason": "damaged", "client_key": key()}, 201)
    run(x)
    assert daily(x)[str(D)]["returned_qty"] == 0  # only asked for
    rid = r["id"] if "id" in r else rows(x, "select max(id) id from returns where company_id = :c")[0]["id"]
    send(x, "d1", "POST", f"/trade/dealer/returns/{rid}/decide", {"approve": True, "condition": "good"})
    assert rows(x, "select key from data_events where company_id = :c and kind = 'return'") == [{"key": f"return:{rid}"}]
    run(x)
    d = daily(x)[str(D)]
    assert (d["delivered_qty"], d["returned_qty"]) == (10, 3)
    assert lines(x, o)[x.p]["delivered"] == 10  # the delivery stays as it was
    with x.eng.connect() as c:
        week = explore.product_detail(c, x.cid, x.p, explore.Filters(), D)["weeks"][-1]
    assert (week["returned"], week["returned_value"]) == (3, 3 * float(lines(x, o)[x.p]["unit_price"]))


def test_the_stock_before_the_order_is_kept_and_an_unknown_one_stays_empty(x):  # noqa: F811
    first = shop_order(x, {x.p: 1})["id"]
    run(x)
    assert lines(x, first)[x.p]["dealer_stock"] is None  # no stock was ever entered
    goods(x, "receive", {x.p: 50})
    with x.eng.begin() as c:
        c.execute(text("update stock_moves set at = at - interval '1 hour' where company_id = :c"), {"c": x.cid})
    o = shop_order(x, {x.p: 5, x.p2: 1})["id"]
    run(x)
    goods(x, "issue", {x.p: 20}, salesman_id=x.sr[0])
    got = lines(x, o)
    assert (got[x.p]["dealer_stock"], got[x.p]["salesmen_stock"], got[x.p2]["dealer_stock"], got[x.p]["company_cartons"]) == (50, 0, 0, None)


def test_11_a_failed_step_is_tried_again_and_then_waits_for_a_person(x, monkeypatch):  # noqa: F811
    o = shop_order(x, {x.p: 5})["id"]
    at = hour(23)

    def broken(*_):
        raise ValueError("no total today")
    monkeypatch.setattr(worker, "totals", broken)
    assert worker.run_batch(at, x.cid) == 1
    e = rows(x, "select * from data_events where company_id = :c")[0]
    assert (e["status"], e["tries"], e["error"], e["next_at"] - at) == ("waiting", 1, "ValueError: no total today", timedelta(minutes=1))
    assert worker.run_batch(at, x.cid) == 0  # not before its time
    for _ in range(7):
        assert worker.run_batch(LATER, x.cid) == 1
        with x.eng.begin() as c:
            c.execute(text("update data_events set next_at = :a where company_id = :c"), {"a": at, "c": x.cid})
    e = rows(x, "select * from data_events where company_id = :c")[0]
    assert (e["status"], e["tries"]) == ("failed", 8)
    assert worker.run_batch(LATER, x.cid) == 0
    monkeypatch.undo()
    with x.eng.begin() as c:
        c.execute(text("update data_events set status = 'waiting', tries = 0 where company_id = :c"), {"c": x.cid})
    assert run(x) == 1 and daily(x)[str(D)]["ordered_qty"] == 5 and o


def test_11b_a_fault_in_the_collection_never_costs_an_order(x, monkeypatch):  # noqa: F811
    monkeypatch.setattr(events, "LINES_SQL", "select no_such_column from nowhere")
    o = shop_order(x, {x.p: 5})["id"]
    assert rows(x, "select 1 k from order_lines where order_id = :o", o=o) and not rows(x, "select 1 k from order_snapshots where order_id = :o", o=o)
    monkeypatch.undo()
    run(x)
    got = lines(x, o)[x.p]
    assert got["ordered"] == 5 and got["late"]


def test_12_the_same_event_twice_counts_once(x):  # noqa: F811
    k = key()
    a, b = shop_order(x, {x.p: 5}, k=k), shop_order(x, {x.p: 5}, k=k)
    assert a["id"] == b["id"]
    e = rows(x, "select key, repeats from data_events where company_id = :c")
    assert [r["repeats"] for r in e] == [1]
    with x.eng.begin() as c:
        events.add(c, x.cid, e[0]["key"], "requested", x.shop["a1"], hour(12), "real", a["id"])
    assert rows(x, "select repeats from data_events where company_id = :c") == [{"repeats": 2}]
    run(x)
    with x.eng.begin() as c:
        c.execute(text("update data_events set status = 'waiting' where company_id = :c"), {"c": x.cid})
    run(x)  # worked off twice: the totals are worked out, not added up
    assert daily(x)[str(D)]["ordered_qty"] == 5


def test_13_a_shop_without_a_place(x):  # noqa: F811
    with x.eng.begin() as c:
        c.execute(text("update shops set geom = null where id = :s"), {"s": x.shop["a1"]})
    o = shop_order(x, {x.p: 5})["id"]
    run(x)
    r = lines(x, o)[x.p]
    assert (r["lon"], r["dealer_km"], r["locality"]) == (None, None, None) and r["upazila_id"]
    assert rows(x, "select steps from data_events where company_id = :c")[0]["steps"]["place"] is False


def test_the_history_keeps_what_was_true_before(x):  # noqa: F811
    shop_order(x, {x.p: 1})
    worker.sweep(hour(12))
    worker.sweep(hour(13))
    q = "select facts from master_history where company_id = :c and kind = 'product' and ref_id = :p order by from_at"
    assert len(rows(x, q, p=x.p)) == 1
    with x.eng.begin() as c:
        c.execute(text("update products set mrp = 777 where id = :p"), {"p": x.p})
    worker.sweep(hour(14))
    assert [r["facts"]["mrp"] for r in rows(x, q, p=x.p)][-1] == 777 and len(rows(x, q, p=x.p)) == 2


def test_every_piece_is_somewhere(x):  # noqa: F811
    for take in ({x.p: 4}, {x.p: 10}, None):
        o = shop_order(x, {x.p: 10})["id"]
        if take:
            answer(x, o)
            bring(x, o, take, **({"next_day": str(D + timedelta(days=1))} if take[x.p] < 10 else {}))
        n = numbers(lines(x, o)[x.p])
        assert n["ordered"] == n["delivered"] + n["refused"] + n["cancelled"] + n["open_qty"], json.dumps(n)
