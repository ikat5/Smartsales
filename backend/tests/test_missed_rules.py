"""The rules for shops that were missed (MASTER_PROMPT.md section 5): pure, no database."""
from datetime import date, time

from app.trade.missed import Rules, Stop, group_of, next_day, place, share, suggest_day, tone, who_passes

R = Rules()
SUN = date(2027, 1, 3)
KM = 1 / (111.195 * R.detour)  # degrees of latitude for one road km


def line(n, step=1.0, start=1):
    """n stops on a straight road north of the dealer, `step` km apart."""
    return [Stop(i, 0.0, step * KM * i) for i in range(start, n + start)]


def test_a_shop_800_m_off_the_road_goes_between_its_two_nearest_stops():
    x = place(line(6), Stop(99, 0.4 * KM, 3.5 * KM), (0, 0), 5, R)
    assert x.fits and x.at == 3 and x.km <= 0.9


def test_a_shop_that_adds_6_km_is_too_far():
    x = place(line(12), Stop(99, 3.05 * KM, 3.5 * KM), (0, 0), 5, R)
    assert not x.fits and x.problem == "far" and x.km > 5


def test_a_full_route_pushes_nobody_out():
    x = place(line(25, 0.1), Stop(99, 0, 0.5 * KM), (0, 0), 5, R)
    assert not x.fits and x.problem == "full"


def test_a_route_that_would_end_after_6_pm_is_full():
    late = Rules(start=time(14), end=time(18))
    assert place(line(10, 0.1), Stop(99, 0, 0.5 * KM), (0, 0), 5, late).fits
    assert place(line(11, 0.1), Stop(99, 0, 0.5 * KM), (0, 0), 5, late).problem == "full"


def test_urgent_shops_go_in_the_first_half_when_it_costs_little():
    stops, shop = line(8, 0.5), Stop(99, 0, 4.2 * KM)
    assert place(stops, shop, (0, 0), 5, R).at == 8
    far = Rules(extra_km=10, extra_min=60, early_min=15)
    assert place(stops, shop, (0, 0), 1, far).at <= 4
    assert place(stops, shop, (0, 0), 1, Rules(extra_km=10, extra_min=60, early_min=1)).at == 8


def test_an_empty_route_and_a_shop_without_a_place():
    assert place([], Stop(9, 0, 0.5 * KM), (0, 0), 5, R).at == 0
    x = place(line(3), Stop(9, None, None), (0, 0), 5, R)
    assert x.fits and x.at == 3 and x.km == 0  # nobody can say that it is far


def test_order_of_need():
    assert [group_of(promised=True), group_of(delivery=True), group_of(missed_days=2), group_of(late_due=True), group_of(missed_days=1)] == [1, 2, 3, 4, 5]
    assert group_of(promised=True, delivery=True, missed_days=9) == 1


def test_thursday_goes_to_saturday_when_friday_is_a_holiday():
    thu = date(2027, 1, 7)
    assert next_day(thu, {4}, set(), set()) == date(2027, 1, 9)
    assert next_day(thu, set(), set(), set()) == date(2027, 1, 8)
    assert next_day(thu, {4}, {date(2027, 1, 9)}, {6}) == date(2027, 1, 11)  # leave on Saturday, market closed on Sunday
    assert next_day(thu, {0, 1, 2, 3, 4, 5, 6}, set(), set()) is None


def test_the_next_time_this_salesman_is_in_that_market():
    free = [date(2027, 1, d) for d in (4, 5, 6, 7, 9)]
    assert suggest_day(free, planned={date(2027, 1, 6)}, usual=[1]) == date(2027, 1, 6)  # a saved plan knows best
    assert suggest_day(free, planned=set(), usual=[5, 5, 0]) == date(2027, 1, 9)  # else the weekday he came most often
    assert suggest_day(free, planned=set(), usual=[]) == date(2027, 1, 4)
    assert suggest_day(free, planned=set(), usual=[5]) == date(2027, 1, 4)  # once is no habit
    assert suggest_day([], planned=set(), usual=[]) is None


def test_who_passes_within_2_km_and_has_room():
    shop = Stop(99, 0, 3.5 * KM)
    routes = {1: line(6), 2: [Stop(50, 0, 30 * KM)], 3: line(25, 0.1)}
    assert who_passes(routes, shop, {1: (0, 0), 2: (0, 0), 3: (0, 0)}, not_him=9, r=R) == 1
    assert who_passes(routes, shop, {1: (0, 0), 2: (0, 0), 3: (0, 0)}, not_him=1, r=R) is None


def test_many_shops_are_shared_by_distance_and_nobody_gets_too_many():
    shops = [Stop(100 + i, 0, (0.1 * i) * KM) for i in range(6)] + [Stop(200 + i, 0, (20 + 0.1 * i) * KM) for i in range(4)]
    out = share(shops, {1: line(3, 0.1), 2: [Stop(9, 0, 20 * KM)]}, R)
    assert set(out[1]) == {100 + i for i in range(6)} and set(out[2]) == {200 + i for i in range(4)}
    small = Rules(most=4)
    out = share(shops, {1: line(3, 0.1), 2: [Stop(9, 0, 20 * KM)]}, small)
    assert len(out[1]) == 1 and len(out[2]) == 3  # the rest stays a question


def test_the_colour_says_how_long():
    assert [tone(0), tone(1), tone(2), tone(3)] == [None, "yellow", "red", "answer"]
