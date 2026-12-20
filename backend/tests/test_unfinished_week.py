"""The newest week is left out of the analyses until its daily sales reach Sunday."""
from datetime import date

import pandas as pd
import pytest

from engines.data import drop_unfinished_week

SALES = pd.DataFrame({"week_start": pd.to_datetime(["2026-11-30", "2026-12-07"]), "qty": [10.0, 2.0]})


@pytest.mark.parametrize("last_day, weeks", [
    (None, 2),                   # the company sends weekly totals
    (date(2026, 12, 7), 1),      # only Monday is in
    (date(2026, 12, 12), 1),     # Saturday
    (date(2026, 12, 13), 2),     # Sunday: the week is complete
    (date(2026, 12, 2), 2),      # daily sales of an older week; the newest week is a weekly total
])
def test_week_counts_from_sunday(last_day, weeks):
    assert len(drop_unfinished_week(SALES, last_day)) == weeks


def test_the_only_week_is_kept_and_no_sales_stay_empty():
    assert len(drop_unfinished_week(SALES.tail(1), date(2026, 12, 7))) == 1
    assert drop_unfinished_week(SALES.head(0), date(2026, 12, 7)).empty
