"""The shop follows its delivery: a position only while this shop is the next stop, never before, after, or for another shop."""

import pytest
from sqlalchemy import text
from tests.test_day_plan_api import D, _clock, clock, cl, get, plan, send, w  # noqa: F401  (fixtures)
from tests.test_distribution_flow import answer, bring, shop_order, x  # noqa: F401

from app.shops import track
from app.shops.track import place_in_line


@pytest.mark.parametrize("stops,want", [([], None), ([(1, False)], 0), ([(5, False), (1, False)], 1), ([(5, True), (1, False)], 0), ([(1, True)], None), ([(5, False)], None)])
def test_place_in_line_counts_only_open_stops_before(stops, want):
    assert place_in_line([{"id": i, "done": d} for i, d in stops], 1) == want


@pytest.fixture
def coming(x, monkeypatch):  # noqa: F811
    """An accepted order of shop a1 that comes today. Today's list is a1, a2. The road server answers with 4 minutes."""
    monkeypatch.setattr(track, "road_way", lambda a, b: {"km": 0.4, "minutes": 4, "kind": "road", "path": [list(a), list(b)]})
    clock(D, 8)
    x.order = shop_order(x, {x.p: 2})["id"]
    answer(x, x.order)
    with x.eng.begin() as c:
        c.execute(text("update orders set delivery_day = :d where id = :o"), {"d": D, "o": x.order})
    return x


def look(x, who="o", code=200, oid=None):  # noqa: F811
    r = cl.get(f"/shops/me/orders/{oid or x.order}/track", headers=x.h[who]) if who else cl.get(f"/shops/me/orders/{x.order}/track")
    assert r.status_code == code, r.text
    return r.json()


def go(x):  # noqa: F811
    clock(D, 9)
    send(x, "s1", "POST", "/field/sr/check-in", {"lon": x.lon, "lat": x.lat})
    clock(D, 10)
    send(x, "s1", "POST", "/field/sr/ping", {"lon": x.lon, "lat": x.lat, "accuracy": 8})


def test_the_position_is_shown_only_on_the_way_to_this_shop(coming):
    r = look(coming)
    assert r["salesman"]["name"] and (r["before"], r["live"], r["way"]) == (None, None, None)  # work has not started
    go(coming)
    r = look(coming)
    assert (r["before"], r["way"]["minutes"], r["live"]["lon"]) == (0, 4, pytest.approx(coming.lon))
    look(coming)
    with coming.eng.connect() as c:  # the look is written down, once an hour
        assert c.execute(text("select count(*) from location_views where salesman_id = :s"), {"s": coming.sr[0]}).scalar() == 1
    clock(D, 10, 30)
    assert (look(coming)["before"], look(coming)["live"]) == (0, None)  # an old position is not shown
    send(coming, "s1", "POST", "/field/sr/ping", {"lon": coming.lon, "lat": coming.lat, "accuracy": 8})
    v = send(coming, "s1", "POST", "/field/sr/visits", {"shop_id": coming.shop["a1"], "lon": coming.lon, "lat": coming.lat})
    send(coming, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": "no_need"})
    assert (look(coming)["before"], look(coming)["live"]) == (None, None)  # the visit is over


def test_another_shop_comes_first(coming):
    with coming.eng.begin() as c:
        c.execute(text("update sr_day_shops set pos = case when shop_id = :a then 2 else 1 end where salesman_id = :s and day = :d"), {"a": coming.shop["a1"], "s": coming.sr[0], "d": D})
    go(coming)
    r = look(coming)
    assert (r["before"], r["live"], r["way"]) == (1, None, None)


def test_no_position_after_work_or_for_a_closed_or_later_order(coming):
    go(coming)
    later = shop_order(coming, {coming.p: 1})["id"]
    assert look(coming, oid=later)["salesman"] is None  # not accepted yet
    answer(coming, later)
    assert look(coming, oid=later)["salesman"] is None  # comes tomorrow
    bring(coming, coming.order)
    assert look(coming)["salesman"] is None
    with coming.eng.begin() as c:
        c.execute(text("update orders set status = 'placed' where id = :o"), {"o": coming.order})
    send(coming, "s1", "POST", "/field/sr/end-day", {})
    assert look(coming)["live"] is None


def test_who_may_look(coming):
    look(coming, None, 401)
    look(coming, "d1", 403)
    look(coming, "s1", 403)
    look(coming, code=404, oid=999_999_999)
    with coming.eng.begin() as c:  # an order of another shop
        c.execute(text("update orders set shop_id = :b where id = :o"), {"b": coming.shop["b1"], "o": coming.order})
    look(coming, code=404)
