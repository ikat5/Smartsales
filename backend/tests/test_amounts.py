"""Pieces to taka, without a database."""
from decimal import Decimal

from app.trade.amounts import amount, cents, of_order, priced, total
from app.trade.company_orders import state, suggest
from app.trade.receipts import share


def test_one_rounding_rule_half_up():
    assert [float(cents(v)) for v in ("0.005", "0.015", "1.004", "2.675")] == [0.01, 0.02, 1.0, 2.68]
    assert amount(3, Decimal("33.335")) == 100.01  # 100.005 goes up; a float would give 100.0


def test_no_price_is_no_amount_and_zero_pieces_are_zero():
    assert (amount(5, None), amount(None, 5), amount(0, 5)) == (None, None, 0.0)
    assert total([(2, "10.10"), (3, None), (0, 7)]) == 20.2
    assert priced([{"product_id": 1, "qty": 2}, {"product_id": 2, "qty": 2}], {1: Decimal("1.25")}, "qty") == [
        {"product_id": 1, "qty": 2, "price": 1.25, "qty_amount": 2.5}, {"product_id": 2, "qty": 2, "price": None, "qty_amount": None}]


def lines(*x):
    return [{"product_id": i, "qty": q, "unit_price": 50.0, "delivered_qty": d} for i, q, d in x]


def test_fifteen_of_twenty():
    rows = lines((1, 20, 15))
    assert of_order(rows, "part_delivered", True, []) == {"pending_qty": 5, "pending_total_value": 250.0, "cancelled_qty": 0, "cancelled_total_value": 0.0}
    assert rows[0]["pending_qty"] == 5


def test_refused_pieces_are_not_pending_and_a_closed_rest_is_cancelled():
    trip = [{"lines": [{"product_id": 1, "delivered": 15, "returned": 2}]}]
    assert of_order(lines((1, 20, 15)), "part_delivered", True, trip)["pending_qty"] == 3
    assert of_order(lines((1, 20, 15)), "part_delivered", False, trip) == {"pending_qty": 0, "pending_total_value": 0.0, "cancelled_qty": 3, "cancelled_total_value": 150.0}
    assert of_order(lines((1, 20, None)), "cancelled", False, [])["cancelled_total_value"] == 1000.0


def test_suggestion_counts_goods_on_the_way_and_a_reserve():
    assert suggest(100, 140, 14, 10, 14) == 4
    assert suggest(100, 140, 14, 10, 14, coming=30) == 1
    assert suggest(100, 140, 14, 10, 14, coming=30, safety_days=2) == 3
    assert suggest(100, 140, 14, 10, 14, coming=500) == 0
    assert suggest(-25, 0, 14, 10, 14) == 3  # shops wait for 25 pieces, nothing sold yet


def test_state_of_a_product():
    assert [state(*x) for x in ((0, 0, None, 0), (5, -1, None, 0), (5, 5, 0.5, 0), (5, 5, 2.0, 0), (5, 5, 3.0, 0), (0, -5, None, 5), (0, -5, None, 4))] == [
        "out", "critical", "critical", "low", "ok", "coming", "out"]


def test_pieces_of_a_day_fill_the_oldest_order_first():
    assert share([(1, {7: 10}), (2, {7: 10, 8: 5})], {7: 14}) == {1: {7: 10}, 2: {7: 4, 8: 0}}
    assert share([], {7: 1}) == {}
