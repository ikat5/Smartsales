"""C2: start-point check-in rules (FR-CHK-01/02). Pure functions; the server's clock is passed in, never the phone's."""
from datetime import datetime, time, timedelta, timezone

import pytest

from app.field.checkin import BD, check_in, distance_m

START = (91.8700, 24.9000)
NINE = time(9, 0)


def at(h, m, s=0, day=21):
    """A moment in Bangladesh time, handed over as UTC the way the server's clock would."""
    return datetime(2026, 12, day, h, m, s, tzinfo=BD).astimezone(timezone.utc)


def east_of_start(metres):
    return (START[0] + metres / (111_320 * 0.9066), START[1])  # cos(24.9 deg) = 0.9066


def test_distance_is_in_metres():
    assert distance_m(START, east_of_start(500)) == pytest.approx(500, rel=0.01)
    assert distance_m(START, START) == 0


def test_fifty_metres_away_at_five_to_nine_is_on_time():
    r = check_in(east_of_start(50), START, 100, NINE, at(8, 55))
    assert (r.inside, r.status) == (True, "on_time") and r.distance_m == pytest.approx(50, rel=0.02)


def test_fifty_metres_away_at_ten_past_nine_is_late():
    assert check_in(east_of_start(50), START, 100, NINE, at(9, 10)).status == "late"


def test_five_hundred_metres_away_is_refused_whatever_the_time():
    for when in (at(8, 0), at(9, 10)):
        r = check_in(east_of_start(500), START, 100, NINE, when)
        assert (r.inside, r.status) == (False, None) and r.distance_m == pytest.approx(500, rel=0.02)


def test_on_time_boundary_exactly_at_work_start_is_on_time_one_second_later_is_late():
    p = east_of_start(10)
    assert check_in(p, START, 100, NINE, at(9, 0, 0)).status == "on_time"
    assert check_in(p, START, 100, NINE, at(9, 0, 1)).status == "late"


def test_radius_boundary_equal_distance_is_inside_just_over_is_refused():
    p = east_of_start(80)
    d = distance_m(p, START)
    assert check_in(p, START, d, NINE, at(8, 0)).inside is True
    assert check_in(p, START, d - 0.01, NINE, at(8, 0)).inside is False


def test_the_clock_is_read_in_bangladesh_time_whatever_zone_it_arrives_in():
    p = east_of_start(10)
    assert check_in(p, START, 100, NINE, datetime(2026, 12, 21, 2, 55, tzinfo=timezone.utc)).status == "on_time"  # 08:55 in Dhaka
    assert check_in(p, START, 100, NINE, datetime(2026, 12, 21, 3, 10, tzinfo=timezone.utc)).status == "late"  # 09:10 in Dhaka


def test_a_clock_without_a_zone_is_refused():
    with pytest.raises(ValueError, match="time zone"):
        check_in(START, START, 100, NINE, datetime(2026, 12, 21, 8, 0))


@pytest.mark.parametrize("radius", [0, -1])
def test_radius_must_be_positive(radius):
    with pytest.raises(ValueError, match="radius"):
        check_in(START, START, radius, NINE, at(8, 0))


def test_bad_coordinates_are_refused():
    with pytest.raises(ValueError, match="coordinate"):
        check_in((float("nan"), 24.9), START, 100, NINE, at(8, 0))
    with pytest.raises(ValueError, match="coordinate"):
        check_in((91.87, 95), START, 100, NINE, at(8, 0))


def test_bd_is_utc_plus_six():
    assert BD.utcoffset(None) == timedelta(hours=6)
