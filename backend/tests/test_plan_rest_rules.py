"""Rules without a database: open amounts, refill suggestions, delivered goods as sales, the follow-up reason."""
from datetime import date, timedelta
from decimal import Decimal as Dec

import pandas as pd

from app.trade.day_plan import PlanMarket, PlanShop, Rules, score
from app.trade.delivered_sales import usable
from app.trade.dues import still_open
from app.trade.refill import suggest
from engines.data import add_delivered

T = date(2026, 12, 28)  # a Monday


def ago(n):
    return T - timedelta(days=n)


def row(kind, i, debit, credit):
    return {"kind": kind, "id": i, "debit": Dec(debit), "credit": None if credit is None else Dec(credit)}


def test_money_pays_the_oldest_entry_first():
    rows = [row("delivery", 1, 100, 20), row("older_due", 2, 50, 0), row("delivery", 3, 70, None), row("delivery", 4, 30, 0), row("payment", 5, 0, 90)]
    assert still_open(rows) == {("delivery", 1): 0, ("older_due", 2): 40, ("delivery", 4): 30}
    assert still_open([]) == {}
    assert still_open([row("older_due", 1, 50, 0), row("reversal", 2, -50, 0)]) == {("older_due", 1): 0}
    assert still_open([row("payment", 1, 0, 500), row("delivery", 2, 100, 0)]) == {("delivery", 2): 0}  # an advance


def test_refill_needs_a_habit_and_says_when():
    weekly = [(1, ago(21), 10), (1, ago(14), 10), (1, ago(7), 30)]
    [x] = suggest(weekly, T, 3, 3)
    assert (x["state"], x["qty"], x["gap_days"], x["since_days"], x["times"]) == ("due", 10, 7, 7, 3)  # the last 30 are not sold yet, so they do not count
    assert suggest(weekly[:2], T, 3, 3) == [] == suggest([], T, 3, 3)
    assert suggest([(1, ago(7), 5)] * 3, T, 3, 3) == []  # one day is one delivery
    assert suggest([(1, d, 0) for d in (ago(3), ago(2), ago(1))], T, 3, 3) == []
    assert suggest([(1, ago(16), 5), (1, ago(9), 5), (1, ago(2), 5)], T, 3, 3)[0]["state"] == "later"
    assert suggest([(1, ago(35), 5), (1, ago(28), 5), (1, ago(21), 5)], T, 3, 3)[0]["state"] == "stopped"
    states = suggest([(1, ago(35), 5), (1, ago(28), 5), (1, ago(21), 5), *((2, d, q) for _, d, q in weekly)], T, 3, 3)
    assert [x["product_id"] for x in states] == [2, 1]


def frame(*weeks, tag="real"):
    return pd.DataFrame([(1, 1, w, 5.0, 50.0, tag) for w in weeks], columns=["shop_id", "product_id", "week_start", "qty", "value", "tags"])


def test_delivered_weeks_join_only_when_nothing_is_doubled_or_missing():
    d = frame(ago(21), ago(14), ago(7), T)
    assert list(usable(d, ago(14), T, 6).week_start) == [ago(7)]  # not the uploaded weeks, not the running one
    assert usable(d, ago(35), T, 6).empty  # a week is missing in between
    assert usable(d, None, T, 6).empty and len(usable(d, None, T, 3)) == 3
    assert usable(frame(), None, T, 1).empty


def test_delivered_sales_in_the_engine_input():
    old = pd.DataFrame({"shop_id": [1], "product_id": [1], "week_start": [pd.Timestamp(ago(14))], "qty": [9.0], "value": [90.0], "stockout": [False], "promo": [False]})
    out, tags = add_delivered(old, frame(ago(7), tag="real,simulated"), ago(14), T, 6)
    assert list(out.qty) == [9.0, 5.0] and tags == ["real", "simulated"] and list(out.columns) == list(old.columns)
    assert add_delivered(old, frame(ago(7)), ago(7), T, 6)[1] == []  # the newest uploaded week is unfinished and was left out
    empty, tags = add_delivered(old.iloc[:0], frame(ago(14), ago(7)), None, T, 2)
    assert len(empty) == 2 and tags == ["real"]


def test_a_day_to_come_back_is_a_reason():
    r = Rules({"promise": 60, "promise_late_per_day": 5, "promise_late_days_max": 10, "goods_arrive": 40, "followup": 35, "never_visited": 30, "owes": 25, "missed": 20,
               "visit_due": 20, "order_due": 15, "haat_tomorrow": 10, "any_shop": 1}, {"other": 7}, 40, 5, 1.25)
    assert score(PlanShop(1, 1, 1, 1, last_visit=ago(1), followup=True), PlanMarket(1), T, r) == (36, [{"code": "followup"}])
