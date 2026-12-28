"""Dealer areas: the suggestion, publishing with a day, history; and the company's holidays in the routes."""
from datetime import date, timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy import text

from app.trade.holidays import HolidayIn, counts
from app.trade.territory import Rules, suggest
from tests.test_day_plan_api import D, _clock, cl, clock, get, names, night_rule, plan, send, w  # noqa: F401
from tests.test_missed_api import moves, stops

R = Rules(keep_km=5, load_weight=0.5, reach_km=40, detour=1.3)
KM = 1 / (111.195 * 1.3)
NEXT = D + timedelta(1)


def dealer(i, km, active=True):
    return {"id": i, "lon": None if km is None else 0.0, "lat": None if km is None else km * KM, "active": active}


def market(i, km, now=None, shops=10, inside=None):
    return {"id": i, "lon": None if km is None else 0.0, "lat": None if km is None else km * KM, "shops": shops, "dealer_id": now, "inside": inside}


def one(m, *dealers):
    x = suggest([m], list(dealers), R)[0]
    return x["dealer_id"], x["why"]


def test_the_nearest_dealer_is_only_the_start():
    a, b = dealer(1, 0), dealer(2, 20)
    assert one(market(1, 5), a, b) == (1, "near")
    assert one(market(1, 5, now=2), a, b) == (1, "near")      # 15 km against 5: worth a change
    assert one(market(1, 8.5, now=2), a, b) == (2, "keep")    # 11.5 against 8.5: stays
    assert one(market(1, 5, inside=2), a, b) == (2, "area")   # the company drew the area
    assert one(market(1, 5, now=2), a, dealer(2, 0, active=False)) == (1, "near")
    assert one(market(1, 100), a, b) == (None, "far")
    assert one(market(1, 100, now=1), a, b) == (1, "keep")    # far, but somebody does it
    assert one(market(1, None, now=1), a, b) == (1, "no_place")
    assert one(market(1, 5)) == (None, "no_place") and suggest([], [a], R) == []


def test_a_dealer_with_many_shops_counts_as_farther():
    got = suggest([market(i, 1, shops=50) for i in range(1, 5)] + [market(9, 11, shops=10)], [dealer(1, 0), dealer(2, 24)], R)
    assert {x["market_id"]: x["dealer_id"] for x in got}[1] == 1 and got[-1] == {"market_id": 9, "dealer_id": 2, "why": "balance", "km": 13.0, "changes": True}


def publish(w, *items, day=D, code=200, who="boss", **kw):  # noqa: F811
    return send(w, who, "POST", "/trade/territories/publish", {"from_day": str(day), "items": [dict(i) for i in items]} | kw, code)


def owner(w, m):  # noqa: F811
    with w.eng.connect() as c:
        return c.execute(text("select dealer_id from markets where id = :m"), {"m": w.mk[m]}).scalar()


def test_a_market_moves_on_its_day_and_the_history_stays(w):  # noqa: F811
    t = publish(w, {"kind": "market", "market_id": w.mk["B"], "dealer_id": w.d2}, day=NEXT, reason="closer to D2")
    assert owner(w, "B") == w.d1 and [x["dealer"] for x in t["waiting"]] == ["D2"]
    assert [a["name"] for a in get(w, "d2", "/trade/dealer/territory")["areas"]] == ["B"]  # the dealer sees what comes
    clock(NEXT, 8)
    mine = get(w, "d2", "/trade/dealer/territory")
    assert owner(w, "B") == w.d2 and {m["name"]: [s["name"] for s in m["shops"]] for m in mine["markets"]} == {"B": ["b1"], "C": ["c1"]}
    assert next(m["since"] for m in mine["markets"] if m["name"] == "B") == str(NEXT)
    publish(w, {"kind": "market", "market_id": w.mk["B"], "dealer_id": None}, day=NEXT + timedelta(2), reason="nobody")
    clock(NEXT + timedelta(3), 8)
    h = [x for x in get(w, "boss", "/trade/territories")["history"] if x["name"] == "B"]
    assert [(x["dealer"], x["from_day"], x["to_day"]) for x in h] == [(None, str(NEXT + timedelta(2)), None), ("D2", str(NEXT), str(NEXT + timedelta(1)))]
    assert h[1]["reason"] == "closer to D2" and h[1]["published_by"]


def test_the_salesmans_list_follows_the_new_area_and_orders_stay(w):  # noqa: F811
    from tests.test_day_plan_api import order
    oid = order(w, "b1", D)
    publish(w, {"kind": "market", "market_id": w.mk["B"], "dealer_id": w.d2})
    assert "b1" not in str(get(w, "d1", "/trade/dealer/day-plan")["rest"]) and "b1" in str(get(w, "d2", "/trade/dealer/day-plan"))
    with w.eng.connect() as c:
        assert c.execute(text("select dealer_id from orders where id = :o"), {"o": oid}).scalar() == w.d1


def test_an_upazila_or_a_drawn_area_takes_the_markets_inside(w):  # noqa: F811
    with w.eng.connect() as c:
        upa = c.execute(text("select upazila_id from shops where id = :s"), {"s": w.shop["a1"]}).scalar()
    t = publish(w, {"kind": "upazila", "unit_id": upa, "dealer_id": w.d2})
    assert [owner(w, m) for m in "ABC"] == [w.d2] * 3 and [a["kind"] for a in t["areas"]] == ["upazila"]
    # a market named by itself wins on the same day, and the area stays
    t = publish(w, {"kind": "market", "market_id": w.mk["A"], "dealer_id": w.d1})
    assert owner(w, "A") == w.d1 and len(t["areas"]) == 1
    x, y, d = w.lon, w.lat, .01
    box = [[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d]]
    publish(w, {"kind": "area", "boundary": box, "dealer_id": w.d1}, code=422)  # no name
    publish(w, {"kind": "area", "boundary": [box[0], box[2], box[1], box[3]], "name": "Knot", "dealer_id": w.d1}, code=422)
    t = publish(w, {"kind": "area", "boundary": box, "name": "Bazar", "dealer_id": w.d1})
    assert [owner(w, m) for m in "ABC"] == [w.d1] * 3
    # a new market inside a published area belongs to its dealer
    i = send(w, "boss", "POST", "/field/markets", {"name": "New", "lon": x, "lat": y}, 201)["id"]
    assert next(m for m in get(w, "boss", "/trade/territories")["markets"] if m["id"] == i)["dealer_id"] == w.d1
    area = next(a["id"] for a in t["areas"] if a["kind"] == "area")
    assert "Bazar" not in [a["name"] for a in send(w, "boss", "POST", f"/trade/territories/{area}/end", {"reason": "drawn wrong"})["areas"]]
    assert owner(w, "A") == w.d1


def test_the_old_ways_to_set_markets_write_the_history_too(w):  # noqa: F811
    send(w, "boss", "PUT", f"/trade/dealers/{w.d2}/markets", {"market_ids": [w.mk["A"], w.mk["C"]]})
    send(w, "boss", "PUT", f"/field/markets/{w.mk['B']}", {"name": "B", "lon": w.lon, "lat": w.lat, "dealer_id": w.d2})
    assert [owner(w, m) for m in "ABC"] == [w.d2] * 3
    assert {(x["name"], x["dealer"]) for x in get(w, "boss", "/trade/territories")["history"] if x["to_day"] is None} == {("A", "D2"), ("B", "D2"), ("C", "D2")}


def test_place_status_and_suggestion(w):  # noqa: F811
    path = f"/trade/dealers/{w.d2}/place"
    send(w, "boss", "PUT", path, {"lon": w.lon}, 422)
    send(w, "boss", "PUT", path, {"lon": w.lon, "lat": w.lat, "active": False}, 409)  # still has a market
    send(w, "boss", "PUT", path, {"lon": w.lon, "lat": w.lat})
    d = next(x for x in get(w, "boss", "/trade/dealers") if x["id"] == w.d2)
    assert (d["lon"], d["active"]) == (pytest.approx(w.lon), True)
    s = get(w, "boss", "/trade/territories/suggestion")
    assert s["without_place"] == ["D1"] and {x["market_id"]: (x["dealer_id"], x["why"]) for x in s["rows"]}[w.mk["C"]] == (w.d2, "keep")
    assert owner(w, "A") == w.d1  # a suggestion changes nothing
    publish(w, {"kind": "market", "market_id": w.mk["C"], "dealer_id": w.d1})
    send(w, "boss", "PUT", path, {"lon": w.lon, "lat": w.lat, "active": False})
    publish(w, {"kind": "market", "market_id": w.mk["C"], "dealer_id": w.d2}, code=422)
    send(w, "d2", "POST", "/trade/dealer/company-orders", {"lines": [{"product_id": w.p, "cartons": 1}], "client_key": "k" * 9}, 409)


def test_who_may_change_areas_and_holidays(w):  # noqa: F811
    item = {"kind": "market", "market_id": w.mk["A"], "dealer_id": w.d2}
    publish(w, item, who="d1", code=403), publish(w, item, day=D - timedelta(1), code=422), publish(w, item, item, code=422)
    publish(w, {"kind": "market", "market_id": 10**9, "dealer_id": w.d2}, code=422), publish(w, {**item, "dealer_id": 10**9}, code=422), publish(w, code=422)
    send(w, "d1", "POST", "/trade/holidays", {"name": "Mine", "weekday": 4}, 403)
    for path, no in (("/trade/territories", "d1"), ("/trade/territories/suggestion", "s1"), ("/trade/holidays", "d1"), ("/trade/dealer/territory", "boss"), ("/trade/holidays/mine", "boss")):
        assert cl.get(path).status_code == 401
        get(w, no, path, 403)
    send(w, "boss", "POST", "/trade/territories/999999999/end", {"reason": "none"}, 404)


# ---------- holidays ----------
def h(**kw):
    return {"day": None, "weekday": None, "from_day": None, "to_day": None, "dealers": None, "areas": None} | kw


def test_when_a_holiday_counts():
    fri = date(2027, 3, 5)
    assert counts(h(day=fri), fri, 1, set()) and not counts(h(day=fri), fri + timedelta(7), 1, set())
    week = h(weekday=4, from_day=fri, to_day=fri + timedelta(7))
    assert [counts(week, fri + timedelta(d), 1, set()) for d in (-7, 0, 1, 7, 14)] == [False, True, False, True, False]
    assert counts(h(day=fri, dealers=[1]), fri, 1, set()) and not counts(h(day=fri, dealers=[1]), fri, 2, set())
    assert counts(h(day=fri, areas=["u"]), fri, 2, {"u"}) and not counts(h(day=fri, areas=["u"]), fri, 2, {"v"})


@pytest.mark.parametrize("bad", [{}, {"day": D, "weekday": 1}, {"day": D, "from_day": D}, {"weekday": 1, "from_day": D, "to_day": D - timedelta(1)}, {"weekday": 7}])
def test_a_holiday_is_one_day_or_a_weekday(bad):
    with pytest.raises(ValidationError):
        HolidayIn(name="Eid", **bad)


def holiday(w, code=201, **kw):  # noqa: F811
    return send(w, "boss", "POST", "/trade/holidays", {"name": "Eid"} | {k: str(v) if isinstance(v, date) else v for k, v in kw.items()}, code)


def test_friday_is_a_working_day_until_the_company_says_otherwise(w, night_rule):  # noqa: F811
    fri = date(2027, 3, 5)
    clock(fri - timedelta(1), 21)
    assert get(w, "d1", f"/trade/dealer/day-plan?day={fri}")["status"] == "auto"


def test_no_route_by_itself_on_a_holiday_and_the_rest_works(w, night_rule):  # noqa: F811
    holiday(w, day=NEXT)
    holiday(w, day=NEXT, code=409)
    clock(D, 21)
    p = get(w, "d1", "/trade/dealer/day-plan")
    assert p["status"] == "suggested" and names(p, w.sr[0]) == [] and {m["holiday"] for m in p["markets"]} == {"Eid"}
    assert "holiday in A" in plan(w, (w.sr[0], "A", ["a1"]), code=409)["detail"]
    clock(NEXT, 9)
    assert get(w, "s1", "/field/sr/today") | {"holiday": "Eid", "market": None} == get(w, "s1", "/field/sr/today")
    assert get(w, "d1", "/trade/dealer/today")["holiday"] == "Eid"
    send(w, "d1", "POST", f"/trade/dealer/shops/{w.shop['a1']}/payment", {"due_added": 50})  # dues stay open
    get(w, "d1", "/trade/dealer/stock"), get(w, "d1", "/trade/dealer/company-orders")
    assert [(x["day"], x["name"]) for x in get(w, "s1", "/trade/holidays/mine")] == [(str(NEXT), "Eid")]


def test_a_holiday_of_one_dealer_or_one_area(w):  # noqa: F811
    with w.eng.connect() as c:
        upa = c.execute(text("select upazila_id from shops where id = :s"), {"s": w.shop["a1"]}).scalar()
    holiday(w, weekday=NEXT.weekday(), dealers=[w.d1])
    assert get(w, "d2", "/trade/holidays/mine") == [] and get(w, "d1", "/trade/holidays/mine")[0]["day"] == str(NEXT)
    assert get(w, "d1", "/trade/dealer/route-settings")["weekly_off"] == [NEXT.weekday()]
    row = holiday(w, name="Fair", day=NEXT + timedelta(1), areas=[upa])
    assert [x["name"] for x in get(w, "d2", "/trade/holidays/mine")] == ["Fair"] and next(x for x in row if x["name"] == "Fair")["area_names"]
    holiday(w, day=NEXT, dealers=[10**9], code=422), holiday(w, day=NEXT, areas=["nowhere"], code=422), holiday(w, day=D - timedelta(1), code=422)


def test_a_missed_shop_jumps_over_a_holiday_and_a_closed_day_counts_against_nobody(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=D)
    holiday(w, day=D), holiday(w, day=NEXT)  # said after the route was made
    clock(D, 22, 5)
    get(w, "d1", "/trade/dealer/day-plan")
    assert {s["miss_reason"] for s in stops(w, D).values()} == {"holiday"}
    assert {(m["to_day"], m["status"], m["missed_days"]) for m in moves(w)} == {(D + timedelta(2), "moving", 0)}


def test_changing_a_holiday_keeps_what_was(w):  # noqa: F811
    i = holiday(w, name="Weekly", weekday=D.weekday())[0]["id"]
    clock(D + timedelta(3), 9)
    rows = send(w, "boss", "PUT", f"/trade/holidays/{i}", {"name": "Weekly", "weekday": 0})
    assert [(x["weekday"], x["from_day"]) for x in rows] == [(0, str(D + timedelta(3)))]
    with w.eng.connect() as c:
        assert c.execute(text("select to_day from holidays where id = :i"), {"i": i}).scalar() == D + timedelta(2)
        assert set(c.execute(text("select what from change_log where company_id = :c"), {"c": w.cid}).scalars()) == {"holiday_added", "holiday_changed"}
    assert send(w, "boss", "DELETE", f"/trade/holidays/{rows[0]['id']}", None) == []
    send(w, "boss", "DELETE", f"/trade/holidays/{rows[0]['id']}", None, 404)
