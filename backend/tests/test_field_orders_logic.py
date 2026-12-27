"""C3: the order rules as pure functions (no database, no HTTP)."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.field.orders import Line, delivery_day, order_no, order_status, order_total, split_lines, visit_minutes


def test_refused_lines_become_failed_pushes_the_rest_order_lines():
    lines = [Line(1, 5), Line(2, 3, refused=True), Line(3, 7)]
    kept, refused = split_lines(lines)
    assert [x.product_id for x in kept] == [1, 3]
    assert [x.product_id for x in refused] == [2]
    assert order_status(kept) == "requested"


def test_all_refused_cancels_the_order():
    kept, refused = split_lines([Line(1, 5, refused=True), Line(2, 1, refused=True)])
    assert kept == [] and len(refused) == 2
    assert order_status(kept) == "cancelled"


def test_cancel_marks_every_line_refused_even_the_ones_not_marked():
    kept, refused = split_lines([Line(1, 5), Line(2, 3, refused=True)], cancel=True)
    assert kept == [] and [x.product_id for x in refused] == [1, 2]


def test_no_lines_is_no_order():
    assert split_lines([]) == ([], [])


@pytest.mark.parametrize("bad", [Line(1, 0), Line(1, -2)])
def test_quantity_must_be_a_positive_number_of_pieces(bad):
    with pytest.raises(ValueError, match="more than 0"):
        split_lines([bad])


def test_the_same_product_twice_is_refused_with_a_clear_message():
    with pytest.raises(ValueError, match="once"):
        split_lines([Line(4, 1), Line(4, 2)])


def test_delivery_is_the_next_day_across_month_and_year_ends():
    assert delivery_day(date(2026, 12, 20)) == date(2026, 12, 21)
    assert delivery_day(date(2026, 12, 31)) == date(2027, 1, 1)


def test_order_number_is_the_day_and_the_unique_id():
    assert order_no(date(2026, 12, 20), 1042) == "261220-1042"


def test_total_is_pieces_times_server_price_to_the_paisa():
    assert order_total([(10, "10.10"), (3, "0.05")]) == pytest.approx(101.15)
    assert order_total([]) == 0


def test_visit_minutes_come_from_the_server_times_and_never_go_negative():
    t = datetime(2026, 12, 20, 4, 0, tzinfo=timezone.utc)
    assert visit_minutes(t, t + timedelta(minutes=17, seconds=30)) == 17.5
    assert visit_minutes(t, t) == 0
    assert visit_minutes(t, t - timedelta(minutes=1)) == 0
    assert visit_minutes(t, None) is None
