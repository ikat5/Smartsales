"""Which shops go on whose list: the pure rules of the dealer's daily plan."""
from datetime import date, timedelta

import pytest

from app.trade.day_plan import PlanMarket, PlanShop, build, score
from app.trade.day_plan_store import _rules

DAY = date(2027, 1, 6)  # a Wednesday
R = _rules()
M = PlanMarket(1)


def ago(n):
    return DAY - timedelta(days=n)


def shop(i=1, market=1, **kw):
    return PlanShop(**{"id": i, "market_id": market, "route_id": market, "seq": i, "lon": 91.8 + i / 10000, "lat": 24.9, "last_visit": ago(1), **kw})


def codes(s, m=M):
    return [x["code"] for x in score(s, m, DAY, R)[1]]


@pytest.mark.parametrize("kw, want", [
    ({}, []),
    ({"owed": 500}, ["owes"]),
    ({"owed": 500, "promised_day": DAY}, ["promise_today"]),
    ({"owed": 500, "promised_day": ago(2)}, ["promise_late"]),
    ({"owed": 500, "promised_day": ago(-1)}, []),  # nobody asks before the day
    ({"owed": 0, "promised_day": DAY}, []),
    ({"owed": -20}, []),  # paid in advance
    ({"arriving": True}, ["goods_arrive"]),
    ({"missed": True}, ["missed"]),
    ({"last_visit": None}, ["never_visited"]),
    ({"last_visit": ago(2), "tier": "A"}, []),
    ({"last_visit": ago(3), "tier": "A"}, ["visit_due"]),
    ({"last_visit": ago(6), "tier": "Z"}, []),
    ({"last_visit": ago(7)}, ["visit_due"]),
    ({"first_order": ago(20), "last_order": ago(10), "order_days": 3}, ["order_due"]),
    ({"first_order": ago(20), "last_order": ago(4), "order_days": 3}, []),
    ({"first_order": ago(20), "last_order": ago(10), "order_days": 2}, []),
])
def test_reasons(kw, want):
    assert codes(shop(**kw)) == want


def test_haat_counts_the_day_before():
    assert codes(shop(), PlanMarket(1, haat_days=(3,))) == ["haat_tomorrow"]
    assert codes(shop(), PlanMarket(1, haat_days=(2,))) == []


def test_a_late_promise_counts_more_each_day_up_to_a_limit():
    p = [score(shop(owed=1, promised_day=ago(n)), M, DAY, R)[0] for n in (0, 1, 10, 50)]
    assert p[0] < p[1] < p[2] == p[3]


def test_nothing_to_plan():
    assert build([], [M], {1: set()}, DAY, R) == ({}, {})
    assert build([shop()], [M], {}, DAY, R)[0] == {}
    assert build([shop()], [PlanMarket(1, closed_days=(2,))], {1: set()}, DAY, R)[0] == {}
    assert build([shop()], [PlanMarket(1, ready=False)], {1: set()}, DAY, R)[0] == {}


def test_the_most_urgent_shops_fit_and_are_walked_in_route_order():
    shops = [shop(i) for i in range(1, 61)] + [shop(99, owed=10, promised_day=DAY)]
    lists, _ = build(shops, [M], {7: set()}, DAY, R)
    market, ids = lists[7]
    assert market == 1 and len(ids) == R.limit and ids[-1] == 99 and ids == sorted(ids)


def test_two_salesmen_share_one_market_in_two_pieces():
    lists, _ = build([shop(i) for i in range(1, 12)], [M], {1: set(), 2: set()}, DAY, R)
    assert [x[1] for x in lists.values()] == [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11]] or lists[1][1] + lists[2][1] == list(range(1, 12))
    assert {len(x[1]) for x in lists.values()} == {5, 6}


def test_a_salesman_keeps_the_usual_market():
    shops = [shop(1, 1), shop(2, 2)]
    lists, _ = build(shops, [M, PlanMarket(2)], {1: {2}, 2: {1}}, DAY, R)
    assert {s: m for s, (m, _) in lists.items()} == {1: 2, 2: 1}


@pytest.mark.parametrize("lon, joins", [(91.82, True), (92.9, False), (None, False)])
def test_promised_money_in_another_market_joins_a_near_list(lon, joins):
    busy = [shop(i, last_visit=None) for i in range(1, 6)]
    far = shop(50, 2, lon=lon, owed=100, promised_day=DAY)
    lists, _ = build([*busy, far], [M, PlanMarket(2)], {1: set()}, DAY, R)
    assert lists[1][0] == 1 and (50 in lists[1][1]) is joins


def test_no_market_waits_and_no_shop_is_left_out_while_there_is_room():
    lists, _ = build([shop(1), shop(2), shop(3), shop(4, 2)], [M, PlanMarket(2)], {1: set(), 2: set()}, DAY, R)
    assert sorted(x for _, x in lists.values()) == [[1, 2, 3], [4]]
