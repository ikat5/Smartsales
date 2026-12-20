"""C5: geo-fence breach detection as a state machine over one SR's pings for one day (FR-GEO-03/04)."""
from datetime import datetime, time, timezone

import pytest

from app.field.breach import find_breaches
from app.field.checkin import BD

START, END = time(9, 0), time(18, 0)


def ping(h, m, inside, day=21):
    return (datetime(2026, 12, day, h, m, tzinfo=BD).astimezone(timezone.utc), inside)


def run(pings, **kw):
    return find_breaches(pings, START, END, **kw)


def local(dt):
    return dt.astimezone(BD).strftime("%H:%M")


def test_leaving_at_noon_and_returning_at_ten_past_one_is_one_seventy_minute_breach():
    b, w = run([ping(11, 0, True), ping(12, 0, False), ping(12, 30, False), ping(13, 10, True), ping(14, 0, True)])
    assert w == [] and len(b) == 1
    assert (local(b[0].start), local(b[0].end), b[0].minutes, b[0].open_at_close) == ("12:00", "13:10", 70, False)


def test_staying_inside_gives_no_breach():
    assert run([ping(9, 30, True), ping(10, 30, True)]) == ([], [])


def test_outside_to_outside_adds_nothing_and_two_trips_give_two_breaches():
    b, _ = run([ping(10, 0, False), ping(10, 5, False), ping(10, 20, True), ping(15, 0, False), ping(15, 10, True)])
    assert [(local(x.start), local(x.end), x.minutes) for x in b] == [("10:00", "10:20", 20), ("15:00", "15:10", 10)]


def test_still_outside_at_work_end_closes_at_work_end():
    b, _ = run([ping(16, 0, True), ping(17, 0, False), ping(17, 50, False)])
    assert (local(b[0].start), local(b[0].end), b[0].minutes, b[0].open_at_close) == ("17:00", "18:00", 60, True)


def test_pings_after_work_end_and_before_work_start_give_none():
    assert run([ping(8, 0, False), ping(8, 59, False), ping(18, 1, False), ping(20, 0, False)]) == ([], [])


def test_a_ping_at_exactly_work_start_and_work_end_counts_as_in_hours():
    b, _ = run([ping(9, 0, False), ping(9, 30, True), ping(17, 30, True), ping(18, 0, False)])
    assert [(local(x.start), x.minutes) for x in b] == [("09:00", 30), ("18:00", 0)]


def test_pings_are_sorted_before_they_are_read():
    b, _ = run([ping(13, 10, True), ping(12, 0, False), ping(11, 0, True)])
    assert len(b) == 1 and b[0].minutes == 70


def test_a_market_without_a_fence_gives_no_breach_and_a_warning():
    b, w = run([ping(12, 0, False)], has_fence=False)
    assert b == [] and len(w) == 1 and "fence" in w[0]


def test_no_pings_gives_nothing():
    assert run([]) == ([], [])


def test_a_clock_without_a_zone_is_refused():
    with pytest.raises(ValueError, match="time zone"):
        run([(datetime(2026, 12, 21, 12, 0), False)])
