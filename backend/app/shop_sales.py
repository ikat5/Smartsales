"""Uploaded shop sales per day, for the dashboard. The last day is the last day that has sales, not today: a sales file
usually arrives after the week it describes."""
from datetime import date, timedelta

import pandas as pd
from sqlalchemy import text

from app.report_frame import weakest_tag

WEEK = timedelta(days=7)
WEEKS_SQL = """select week_start, cast(coalesce(sum(value), 0) as float) sales, array_agg(distinct source_tag) tags
    from sales_weekly where company_id = :cid group by 1"""
DAYS_SQL = """select day, cast(coalesce(sum(value), 0) as float) sales, array_agg(distinct source_tag) tags
    from sales_daily where company_id = :cid group by 1"""


def daily_series(weeks: pd.DataFrame, days: pd.DataFrame, n: int) -> dict:
    """The last `n` days with sales, and the latest recorded period (a day, or a week when only its total is known).

    `sales_weekly` holds every week and `sales_daily` the days that were uploaded one by one, so the part of a week that
    its days do not explain came as a weekly total. That part is spread evenly over the 7 days and tagged `estimated`."""
    if weeks.empty:
        return {"last_day": None, "rows": [], "latest": None}
    totals = {w.week_start: (w.sales, weakest_tag(w.tags)) for w in weeks.itertuples()}
    by_day = {d.day: (d.sales, weakest_tag(d.tags)) for d in days.itertuples()}
    in_days: dict[date, float] = {}
    for day, (sales, _) in by_day.items():
        week = day - timedelta(days=day.weekday())
        in_days[week] = in_days.get(week, 0) + sales

    def is_weekly(week: date) -> bool:
        return week in totals and (week not in in_days or totals[week][0] - in_days[week] > 0.5)  # 0.5: rounding of money

    def on(day: date) -> dict:
        week = day - timedelta(days=day.weekday())
        sales, tag = by_day.get(day, (0.0, "real"))
        spread = is_weekly(week)
        if spread:
            sales += (totals[week][0] - in_days.get(week, 0)) / 7
            tag = weakest_tag([tag, totals[week][1], "estimated"])
        return {"day": day.isoformat(), "sales": round(sales, 2), "source_tag": tag, "spread": spread}

    week = max(totals)
    if is_weekly(week):
        start, last, before = week, week + WEEK - timedelta(days=1), totals.get(week - WEEK)
        sales, tag = totals[week]
    else:
        start = last = max(by_day)
        sales, tag = by_day[last]
        before = by_day.get(last - timedelta(days=1))
    return {"last_day": last.isoformat(), "rows": [on(last - timedelta(days=i)) for i in reversed(range(n))],
            "latest": {"start": start.isoformat(), "end": last.isoformat(), "sales": round(sales, 2),
                       "previous": round(before[0], 2) if before else None, "source_tag": tag}}


def shop_sales(conn, cid, n: int) -> dict:
    weeks, days = (pd.read_sql(text(q), conn, params={"cid": cid}) for q in (WEEKS_SQL, DAYS_SQL))
    return daily_series(weeks, days, n)
