"""One salesman's day: planned route from the supplying dealer, visit status, and no invented times."""
import random
from datetime import date, datetime, timedelta, timezone

import pytest

from app.clock import DHAKA
from app.field import day_route as R
from simulator.erp.field import pick_markets, simulate_day

D = date(2026, 12, 20)
NEXT = D + timedelta(days=1)


def t(h, m=0):
    return datetime(2026, 12, 20, h, m, tzinfo=timezone.utc)


def stop(i, route=1, lon=None):
    return dict(shop_id=i, route_id=route, route=f"R{route}", seq=i, name=f"S{i}", address=None, area="A", upazila="U", lon=91 + i / 100 if lon is None else lon, lat=24.0)


def visit(i, h, dist=10.0, left=None):
    return dict(shop_id=i, name=f"S{i}", ts=t(h), left_at=left, distance_m=dist, source_tag="simulated", lon=91 + i / 100, lat=24.0, at_lon=91.0, at_lat=24.0)


def ping(h, lon, m=0):
    return dict(ts=t(h, m), lon=lon, lat=24.0, accuracy=5, source_tag="simulated")


def build(plan, visits=(), pings=(), dealer=dict(id=1, lon=91.0, lat=24.0), today=NEXT, stored=None):
    return R.build(list(plan), list(visits), list(pings), dealer, stored or {}, D, today, 100, 20, 1.3, 20)


def status(out):
    return {s["shop_id"]: s["status"] for s in out["shops"]}


@pytest.mark.parametrize("dist, want", [(None, "visited"), (0, "verified"), (100, "verified"), (100.1, "outside_location")])
def test_a_visit_is_verified_by_its_distance(dist, want):
    assert status(build([stop(1)], [visit(1, 5, dist)])) == {1: want}


def test_status_of_shops_without_a_visit():
    plan = [stop(1), stop(2), stop(3), stop(4), stop(5, route=2)]
    out = build(plan, [visit(3, 5)], [ping(4, 91.01)])
    assert status(out) == {1: "entered", 2: "skipped", 3: "verified", 4: "missed", 5: "other_route"}
    assert status(build(plan, [visit(3, 5)], today=D))[4] == "pending"
    assert out["counts"] == {"entered": 1, "skipped": 1, "verified": 1, "missed": 1, "other_route": 1} and out["visited"] == 1 and out["assigned"] == 5


def test_planned_route_starts_at_the_dealer_and_says_how_it_was_measured():
    out = build([stop(1), stop(2)])
    first, second = out["planned"]["legs"]
    assert first["to"] == 1 and first["km"] == pytest.approx(1.0, abs=0.05) and first["minutes"] == round(first["km"] * 1.3 / 20 * 60)
    assert out["planned"]["order"] == [1, 2] and out["planned"]["kind"] == "straight line" and out["planned"]["tag"] == "estimated"
    road = {("d1", "s1"): dict(km=5.0, path=[[91.0, 24.0], [91.01, 24.0]])}
    assert build([stop(1), stop(2)], stored=road)["planned"]["kind"] == "part road, part straight line"
    assert build([stop(1)], stored=road)["planned"]["kind"] == "road"
    assert [x["to"] for x in build([stop(1), stop(2)], dealer=None)["planned"]["legs"]] == [2]  # no dealer: from the first shop


def test_actual_order_times_and_distances():
    out = build([stop(1), stop(2), stop(3)], [visit(2, 4, left=t(4, 15)), visit(1, 6)], [ping(4, 91.02), ping(4, 91.02, 10), ping(6, 91.01)])
    by = {s["shop_id"]: s for s in out["shops"]}
    assert out["actual"]["order"] == [2, 1] and out["actual"]["in_order"] is False and out["actual"]["km"] == pytest.approx(1.0, abs=0.1)
    assert by[2]["minutes"] == 15 and by[2]["visit_no"] == 1 and by[2]["from_previous_km"] == pytest.approx(2.0, abs=0.1)  # from the dealer
    assert by[1]["minutes"] is None and by[1]["left"] is None and by[1]["from_previous_km"] == pytest.approx(1.0, abs=0.1)  # still open: no departure
    assert (by[2]["entered_at"], by[2]["exited_at"]) == (t(4), t(4, 10)) and by[3]["arrived"] is None and by[3]["entered_at"] is None


def test_live_position_only_today():
    pings = [ping(4, 91.01)]
    assert build([stop(1)], pings=pings)["live"] is None
    now = build([stop(1)], pings=pings, today=D)
    assert now["live"]["lon"] == 91.01 and now["shops"][0]["from_salesman_km"] == 0


def test_a_verified_visit_wins_over_a_failed_one_and_an_outside_shop_is_kept():
    out = build([stop(1)], [visit(1, 4, 500), visit(1, 5, 20), visit(9, 6)])
    assert status(out) == {1: "verified", 9: "verified"} and [s["on_market"] for s in out["shops"]] == [True, False]


def test_a_day_without_anything():
    out = build([], dealer=None)
    assert out["shops"] == [] and out["planned"]["km"] == 0 and out["actual"]["km"] is None and out["actual"]["tag"] is None and out["assigned"] == 0


def test_default_day():
    d = [D - timedelta(days=2), D + timedelta(days=1)]
    assert R.default_day([*d, D], d[:1], D) == D and R.default_day(d, d[:1], D) == d[0]
    assert R.default_day(d, [], D) == d[1] and R.default_day([], [], D) == D


def test_simulated_day_is_deterministic_and_ends_on_time():
    shops = [(i, 91 + i / 500, 24.0) for i in range(60)]
    s, e = datetime(2026, 12, 19, 9, tzinfo=DHAKA), datetime(2026, 12, 19, 17, tzinfo=DHAKA)
    a = simulate_day(shops, s, e, random.Random("x"), 20, 1.3)
    assert a == simulate_day(shops, s, e, random.Random("x"), 20, 1.3)
    points, visits = a
    assert visits and all(v[1] < v[2] <= e for v in visits) and [p[0] for p in points] == sorted(p[0] for p in points) and points[-1][0] <= e
    assert [v[0] for v in visits] == sorted(v[0] for v in visits) and len(visits) < 60


def test_a_demo_market_holds_only_shops_near_each_other():
    from types import SimpleNamespace as N
    town = [N(id=i, lon=91 + i / 1000, lat=24.0) for i in range(60)]
    got = pick_markets([N(id=99, lon=93.0, lat=25.0), *town])
    assert [len(m) for m in got] == [50, 10, 1] and got[2][0].id == 99
    assert pick_markets([]) == []


# ---- road_line: the drawn line between shops ----
ROAD_AB = {("s1", "s2"): dict(km=1.0, path=[[91.0, 24.0], [91.0, 24.01], [91.01, 24.01]])}


def test_road_line_follows_the_stored_road_either_way_and_gives_no_line_without_one():
    a, b, c = (1, 91.0, 24.0), (2, 91.01, 24.01), (3, 91.02, 24.0)
    assert R.road_line([a, b], ROAD_AB) == [[91.0, 24.0], [91.0, 24.01], [91.01, 24.01]]
    assert R.road_line([a, b, c], ROAD_AB) == []  # b to c has no road: never a straight line
    assert R.road_line([b, a], ROAD_AB) == [[91.01, 24.01], [91.0, 24.01], [91.0, 24.0]]  # stored the other way: reversed


def test_road_line_ignores_a_road_that_no_longer_joins_the_shops_and_repeated_shops():
    moved = (2, 91.5, 24.5)  # the shop moved after the analysis stored the road
    assert R.road_line([(1, 91.0, 24.0), moved], ROAD_AB) == []
    assert R.road_line([(1, 91.0, 24.0), (1, 91.0, 24.0)], ROAD_AB) == []
    assert R.road_line([(1, 91.0, 24.0)], ROAD_AB) == [] and R.road_line([], {}) == []
