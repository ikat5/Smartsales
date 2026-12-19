"""C4 pure logic: which pings are stored, route adherence, phone match. No database."""
from datetime import datetime, time, timezone

import pytest

from app.field.checkin import BD
from app.field.tracking import drop_reason, phone_matches, route_adherence

START, END = time(9, 0), time(18, 0)


def at(h, m=0):
    return datetime(2026, 12, 20, h, m, tzinfo=BD).astimezone(timezone.utc)


def test_ping_before_check_in_is_dropped_whatever_the_time():
    assert drop_reason(at(12), False, START, END) == "not_checked_in"


def test_ping_before_work_start_is_dropped():
    assert drop_reason(at(8, 59), True, START, END) == "before_work_start"


def test_ping_after_work_end_is_dropped():
    assert drop_reason(at(18, 1), True, START, END) == "after_work_end"


@pytest.mark.parametrize("h,m", [(9, 0), (12, 30), (18, 0)])
def test_ping_inside_hours_including_both_boundaries_is_stored(h, m):
    assert drop_reason(at(h, m), True, START, END) is None


def test_market_without_work_end_stores_until_midnight():
    assert drop_reason(at(23, 59), True, START, None) is None


def test_hours_are_bangladesh_time_not_utc():
    # 03:30 UTC is 09:30 in Dhaka: inside; 12:30 UTC is 18:30 in Dhaka: after work end
    assert drop_reason(datetime(2026, 12, 20, 3, 30, tzinfo=timezone.utc), True, START, END) is None
    assert drop_reason(datetime(2026, 12, 20, 12, 30, tzinfo=timezone.utc), True, START, END) == "after_work_end"


def test_adherence_visited_missed_and_outside_on_a_fixture():
    r = route_adherence([[1, 2, 3, 4]], [1, 2, 4, 99])
    assert r["planned"] == [1, 2, 3, 4]
    assert r["visited"] == [1, 2, 4]
    assert r["missed"] == [3]
    assert r["outside"] == [99]
    assert r["in_order"] is True
    assert r["share"] == pytest.approx(0.75)


def test_adherence_flags_a_visit_order_that_differs_from_the_plan():
    assert route_adherence([[1, 2, 3]], [2, 1, 3])["in_order"] is False


def test_adherence_counts_a_revisit_once_and_keeps_first_visit_order():
    r = route_adherence([[1, 2, 3]], [1, 2, 1, 3])
    assert (r["visited"], r["in_order"], r["share"]) == ([1, 2, 3], True, 1.0)


def test_adherence_only_counts_the_routes_the_sr_worked():
    r = route_adherence([[1, 2], [3, 4]], [3])
    assert (r["planned"], r["missed"]) == ([3, 4], [4])


def test_adherence_with_no_visits_misses_every_planned_shop():
    r = route_adherence([[1, 2], [3]], [])
    assert (r["visited"], r["missed"], r["share"]) == ([], [1, 2, 3], 0.0)


def test_adherence_with_no_plan_has_no_share_and_flags_nothing_in_plan():
    r = route_adherence([], [5])
    assert (r["planned"], r["share"], r["in_order"]) == ([], None, True)


def test_a_shop_on_two_routes_is_planned_once():
    assert route_adherence([[1, 2], [2, 3]], [1, 3])["planned"] == [1, 2, 3]


@pytest.mark.parametrize("q", ["01712345678", "+8801712345678", "8801712345678", "008801712345678", "0171-234 5678"])
def test_any_written_format_finds_the_same_sr(q):
    assert phone_matches("01712345678", q)
    assert phone_matches("+8801712345678", q)


def test_other_number_or_missing_or_unparseable_stored_phone_does_not_match():
    assert not phone_matches("01712345679", "01712345678")
    assert not phone_matches(None, "01712345678")
    assert not phone_matches("not a phone", "01712345678")


def test_a_bad_search_number_is_a_value_error_the_api_turns_into_422():
    with pytest.raises(ValueError):
        phone_matches("01712345678", "12")
