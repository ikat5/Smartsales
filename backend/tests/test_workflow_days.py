"""The day of a dealer and a salesman: morning goods by date, extra goods, handing in ends the day, the route after 10 PM, leave,
performance, new shops without a phone, accounts, cash book, months."""
# ruff: noqa: F811  (fixtures of other test files)
import json
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.trade import performance
from tests.test_day_plan_api import D, _clock, begin, cl, clock, get, plan, send, w  # noqa: F401
from tests.test_distribution_flow import T, answer, bring, goods, key, level, shop_order, visit, x  # noqa: F401
from tests.test_workflow_goods import twenty  # noqa: F401

M = "/trade/dealer/morning"
JPG = b"\xff\xd8\xff" + b"0" * 50


def give(x, qty, code=200, **kw):
    return send(x, "d1", "POST", M, {"salesman_id": x.sr[0], "lines": [{"product_id": x.p, "qty": qty}], "client_key": key()} | kw, code)


def count(x, qty, code=200, **kw):
    h = get(x, "s1", "/field/sr/morning")[0]
    return send(x, "s1", "POST", f"/field/sr/morning/{h['id']}/confirm", {"lines": [{"product_id": x.p, "qty": qty}]} | kw, code)


def hand_in(x, cash, qty, code=200, **kw):
    return send(x, "s1", "POST", "/field/sr/closing", {"cash": cash, "stock": [{"product_id": x.p, "qty": qty}] if qty is not None else []} | kw, code)


def accept(x, code=200, **kw):
    return send(x, "d1", "POST", f"/trade/dealer/closings/{get(x, 'd1', '/trade/dealer/closings')[0]['id']}/accept", kw, code)


# ---------- J7: morning goods ----------
def test_morning_and_extra_goods_and_what_is_left(x):
    goods(x, "receive", {x.p: 100})
    order = shop_order(x, {x.p: 20})["id"]
    answer(x, order)
    begin(x)
    give(x, 15)
    count(x, 15)
    give(x, 10, extra=True)
    count(x, 10)
    bring(x, order, {x.p: 18}, who="s1", collected_amount=0)
    day = get(x, "s1", "/field/sr/closing")["today"]
    [g] = day["goods"]
    assert (g["normal"], g["extra"], g["normal_delivered"], g["extra_delivered"], g["remaining"]) == (15, 10, 15, 3, 7)
    assert (g["delivered_amount"], g["remaining_amount"]) == (1800, 700)
    m = get(x, "d1", M)
    me = next(s for s in m["salesmen"] if s["id"] == x.sr[0])
    assert me["given_amount"] == 2500 and [g["extra"] for g in me["given"]] == [True, False] and me["given"][0]["lines"][0]["amount"] == 1000
    [s] = [r for r in m["stock"] if r["product_id"] == x.p]
    assert (s["received"], s["given"], s["closing"]) == (100, 25, 75)


def test_an_earlier_day_stays_as_it_was(x):
    goods(x, "receive", {x.p: 40})
    give(x, 10)
    count(x, 10)
    clock(T, 9)
    goods(x, "receive", {x.p: 5})
    old, new = get(x, "d1", f"{M}?day={D}"), get(x, "d1", M)
    assert (old["past"], old["stock"][0]["closing"], old["salesmen"][0]["given_amount"]) == (True, 30, 1000)
    assert (new["stock"][0]["opening"], new["stock"][0]["received"], new["stock"][0]["closing"]) == (30, 5, 35)
    get(x, "d1", f"{M}?day={T + timedelta(days=1)}", 422)
    get(x, "s1", M, 403)


# ---------- J8: the hand-in ends the day ----------
def test_the_accepted_hand_in_ends_the_day_and_moves_missed_shops(x, twenty):
    begin(x)
    visit(x, "a1")
    bring(x, twenty, who="s1", collected_amount=2000)
    hand_in(x, 2000, 10, 422, reasons=[])  # a2 was missed: say why
    hand_in(x, 2000, 10, 422, reasons=[{"shop_id": x.shop["a2"], "reason": "other"}])
    hand_in(x, 2000, 10, reasons=[{"shop_id": x.shop["a2"], "reason": "rain"}])
    assert get(x, "s1", "/field/sr/day-end")["ended"] is None  # it ends with the dealer's yes, not before
    accept(x)
    end = get(x, "s1", "/field/sr/day-end")
    assert end["ended"]["ended_by"] == "dealer" and [(m["id"], m["reason"]) for m in end["missed"]] == [(x.shop["a2"], "rain")]
    today = get(x, "s1", "/field/sr/closing")["today"]
    assert (today["collected"], today["submitted"], today["closed"]) == (2000, 2000, True) and today["ended_at"]
    assert get(x, "d1", "/trade/dealer/cash-book")["totals"] == {"sales": 2000, "received": 2000, "handed_over": 2000, "credits": 0, "to_company": 0, "balance": 2000}


def test_the_dealer_ends_a_day_only_with_a_reason(x):
    begin(x)
    path = f"/trade/dealer/salesmen/{x.sr[0]}/end-day"
    send(x, "d1", "POST", path, {"day": str(D), "reason": ""}, 422)
    send(x, "d2", "POST", path, {"day": str(D), "reason": "phone is broken"}, 404)
    send(x, "s1", "POST", path, {"day": str(D), "reason": "phone is broken"}, 403)
    send(x, "d1", "POST", path, {"day": str(D + timedelta(days=1)), "reason": "phone is broken"}, 422)
    send(x, "d1", "POST", path, {"day": str(D), "reason": "phone is broken"})
    send(x, "d1", "POST", path, {"day": str(D), "reason": "phone is broken"}, 409)
    with x.eng.connect() as c:
        assert c.execute(text("select note from change_log where company_id = :c and what = 'day_ended_by_dealer'"), {"c": x.cid}).scalar() == "phone is broken"


# ---------- J10: the next day ----------
def test_the_next_route_opens_at_ten_in_the_evening(x):
    clock(D, 21, 59)
    p = get(x, "d1", "/trade/dealer/day-plan")
    assert p["open"] is False and p["opens_at"].startswith(f"{D}T22:00")
    plan(x, (x.sr[0], "A", ["a1"]), code=409, early=None)
    plan(x, (x.sr[0], "A", ["a1"]), early="a holiday tomorrow evening")
    clock(D, 22)
    assert plan(x, (x.sr[0], "A", ["a1", "a2"]), early=None)["open"] is True


def test_a_salesman_on_leave_gets_no_route(x):
    clock(D, 22)
    send(x, "d1", "POST", "/trade/dealer/days-off", {"day": str(T), "salesman_id": x.sr[0], "name": "Family"}, 201)
    p = get(x, "d1", "/trade/dealer/day-plan")
    man = next(m for m in p["salesmen"] if m["id"] == x.sr[0])
    assert man["leave"] == "Family" and man["shops"] == []
    plan(x, (x.sr[0], "A", ["a1"]), code=409, early=None)
    plan(x, (x.sr[1], "A", ["a1"]), early=None)


# ---------- J9, J12, J15: today and the month ----------
def test_the_live_page_shows_the_day_of_a_salesman(x, twenty):
    visit(x, "a1")
    bring(x, twenty, {x.p: 5}, who="s1", collected_amount=100)
    live = get(x, "d1", f"/trade/dealer/live/{x.sr[0]}")
    man = live["salesman"]
    assert (man["day"]["deliveries"], man["day"]["delivered_qty"], man["day"]["delivered_amount"], man["collected"]) == (1, 5, 500, 100)
    stop = next(s for s in man["stops"] if s["id"] == x.shop["a1"])
    assert (stop["done"], stop["owed"], stop["pending_qty"]) == (True, 400, 15) and live["goods"][0]["remaining"] == 25 and live["emergencies"] == []


def test_performance_and_the_month_agree(x, twenty):
    visit(x, "a1")
    bring(x, twenty, {x.p: 5}, who="s1", collected_amount=100)
    p = get(x, "d1", "/trade/dealer/performance")
    me, other = (next(s for s in p["salesmen"] if s["id"] == i) for i in x.sr[:2])
    m = get(x, "s1", "/field/sr/month-days")
    for k in ("visited", "deliveries", "delivered_qty", "delivered_amount", "collected", "present"):
        assert me[k] == m["totals"][k], k
    assert (me["visited"], me["delivered_qty"], me["delivered_amount"], me["collected"], me["completion_pct"], other["present"], other["absent"]) == (1, 5, 500, 100, 50, 0, 0)
    assert x.sr[2] not in {s["id"] for s in p["salesmen"]}  # another dealer's salesman
    assert get(x, "s1", "/field/sr/month-days?month=2027-02")["totals"]["visited"] == 0
    get(x, "s1", "/field/sr/month-days?month=2027-04", 422)
    get(x, "s1", "/field/sr/month-days?month=x", 422)
    get(x, "d1", f"/trade/dealer/performance?date_from={D}&date_to={D - timedelta(days=1)}", 422)


@pytest.mark.parametrize("row, want", [
    ({"checked_in_at": 1, "arrived": "on_time", "leave": None, "has_route": True, "day": D}, "present"),
    ({"checked_in_at": 1, "arrived": "late", "leave": "x", "has_route": True, "day": D}, "late"),
    ({"checked_in_at": None, "arrived": None, "leave": "x", "has_route": True, "day": D}, "leave"),
    ({"checked_in_at": None, "arrived": None, "leave": None, "has_route": False, "day": D - timedelta(days=1)}, "no_route"),
    ({"checked_in_at": None, "arrived": None, "leave": None, "has_route": True, "day": D}, "waiting"),
    ({"checked_in_at": None, "arrived": None, "leave": None, "has_route": True, "day": D - timedelta(days=1)}, "absent")])
def test_state_of_a_day(row, want):
    assert performance.state(row, D) == want


# ---------- J13: new shops ----------
def register(x, code=201, **kw):
    body = {"shop_name": "Rahim Store", "owner_name": "Rahim", "address": "Main road 5", "shop_type": get(x, "s1", "/shops/tasks")["shop_types"][0], "lon": x.lon + 0.002, "lat": x.lat,
            "checklist": dict.fromkeys(get(x, "s1", "/shops/tasks")["checklist"], True)} | kw
    r = cl.post("/shops/tasks/new", headers=x.h["s1"], data={"data": json.dumps(body)}, files=[("photos", ("a.jpg", JPG, "image/jpeg"))])
    assert r.status_code == code, r.text
    return r.json()


def test_a_shop_without_a_phone_is_registered_and_compared_by_name(x):
    i = register(x)["application_id"]
    a = next(a for a in get(x, "d1", "/shops/applications") if a["id"] == i)
    assert (a["phone"], a["status"], a["shop_name"]) == (None, "visited", "Rahim Store")
    assert "Rahim Store" in register(x, 428)["detail"]
    register(x, is_new=True)
    register(x, 422, phone="12")
    send(x, "d1", "POST", f"/shops/applications/{i}/decide", {"decision": "approve", "route_id": x.rt["A"], "reason": "another shop"})
    assert get(x, "d1", "/shops/applications")[-1]["status"] == "approved"


def test_a_request_far_from_every_market_still_reaches_a_dealer(x):
    with x.eng.begin() as c:
        c.execute(text("update markets set start_point = null, fence = null where company_id = :c"), {"c": x.cid})
        c.execute(text("update dealers set point = st_setsrid(st_point(:x, :y), 4326) where id = :d"), {"x": x.lon, "y": x.lat, "d": x.d1})
        i = c.execute(text("""insert into shop_applications (company_id, shop_name, owner_name, phone, address, shop_type, point, location_source, located_at, union_or_ward_id, upazila_id, h3, status, photos, source_tag)
            select company_id, 'Lost', 'L', '+8801700000001', 'Road 1', 'grocery', geom, 'pin', now(), union_or_ward_id, upazila_id, h3, 'pending', '[]', 'real' from shops where id = :s returning id"""),
                      {"s": x.shop["a1"]}).scalar()
    assert i in {a["id"] for a in get(x, "d1", "/shops/applications")}
    assert i not in {a["id"] for a in get(x, "d2", "/shops/applications")}


# ---------- J16, J17: accounts, cash book, reports ----------
def test_accounts_cash_book_and_report_show_the_same_money(x, twenty):
    begin(x)
    bring(x, twenty, {x.p: 10}, who="s1", collected_amount=0)
    r = send(x, "s1", "POST", f"/field/sr/shops/{x.shop['a1']}/payment", {"paid": 600, "method": "bkash", "reference": "TX9", "client_key": key()})
    assert (r["owed"], r["receipt"]["paid"], r["receipt"]["reference"]) == (400, 600, "TX9")
    shop = next(s for s in get(x, "d1", "/trade/dealer/shop-accounts") if s["id"] == x.shop["a1"])
    assert (shop["sales"], shop["paid"], shop["owed"], shop["pending_qty"], shop["pending_amount"], shop["salesman_id"]) == (1000, 600, 400, 10, 1000, x.sr[0])
    b = get(x, "d1", "/trade/dealer/cash-book")
    assert (b["totals"]["received"], b["methods"], [e["reference"] for e in b["entries"] if e["kind"] == "payment"]) == (600, {"bkash": 600}, ["TX9"])
    p = get(x, "d1", "/trade/dealer/period")
    assert (p["sales"], p["collected"], p["delivered_qty"], p["pending"]) == (1000, 600, 10, 1)
    for q, sales in ((f"salesman_id={x.sr[0]}", 1000), (f"salesman_id={x.sr[1]}", 0), (f"shop_id={x.shop['a2']}", 0), (f"product_id={x.p2}", 0), (f"market_id={x.mk['A']}", 1000), (f"market_id={x.mk['B']}", 0)):
        assert get(x, "d1", f"/trade/dealer/period?{q}")["sales"] == sales, q
    h = get(x, "d1", f"/trade/dealer/shops/{x.shop['a1']}/history")
    assert (h["shop"]["owed"], len(h["orders"]), h["assignments"][0]["day"]) == (400, 1, str(D))
    get(x, "d2", f"/trade/dealer/shops/{x.shop['a1']}/history", 404)
    assert all(s["id"] != x.shop["a1"] for s in get(x, "d2", "/trade/dealer/shop-accounts")) and get(x, "d2", "/trade/dealer/cash-book")["entries"] == []


def test_a_new_month_starts_at_zero_and_the_old_one_stays(x, twenty):
    bring(x, twenty, collected_amount=500)
    clock(D + timedelta(days=30), 12)  # the 2nd of the next month
    new, old = get(x, "d1", "/trade/dealer/months")[:2]
    assert (new["sales"], new["collected"], new["orders"]) == (0, 0, 0) and (old["sales"], old["collected"], old["orders"]) == (2000, 500, 1)
    assert get(x, "d1", "/trade/dealer/period")["sales"] == 0 and get(x, "d1", "/trade/dealer/shop-accounts")[0]["owed"] == 1500  # a due is never reset
    assert level(x)["store"] + level(x)["with_salesmen"] == 80


@pytest.mark.parametrize("path", ["performance", "shop-accounts", "cash-book", "months"])
def test_the_new_pages_are_for_the_dealer(x, path):
    get(x, "s1", f"/trade/dealer/{path}", 403)
    assert cl.get(f"/trade/dealer/{path}").status_code == 401
