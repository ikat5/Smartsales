"""Festival calendar and monthly festival features."""

from calendar import monthrange
from collections.abc import Iterable
from datetime import date, timedelta

import holidays
import polars as pl
from holidays.calendars.islamic import _IslamicLunar

# Bijoya Dashami. `holidays` has no Durga Puja for Bangladesh, so these are typed by hand.
DASHAMI = (
    "2015-10-22 2016-10-11 2017-09-30 2018-10-19 2019-10-08 2020-10-26 2021-10-15 "
    "2022-10-05 2023-10-24 2024-10-13 2025-10-02 2026-10-21 2027-10-09"
).split()
EID_BUILD_UP_DAYS = 14  # ASSUMPTION
FESTIVALS = ("ramadan", "eid_al_fitr", "eid_al_adha", "durga_puja", "pohela_boishakh", "wedding")


def calendar(first: int = 2015, last: int = 2027) -> pl.DataFrame:
    lunar = _IslamicLunar()
    rows: list[tuple[int, str, date, date, str, str]] = []
    eid_days: dict[str, list[date]] = {"eid_al_fitr": [], "eid_al_adha": []}
    for year in range(first, last + 1):
        public = holidays.country_holidays("BD", years=year, language="en_US")
        for key, prefix in (("eid_al_fitr", "Eid al-Fitr"), ("eid_al_adha", "Eid al-Adha")):
            days = sorted(d for d, name in public.items() if name.startswith(prefix))
            eid_days[key] += days[:1]
            rows.append(
                (year, key, days[0], days[-1], "holidays package (moon-sighting)", "ASSUMPTION")
            )
        # Bangladesh usually starts Ramadan a day after the calculated date.
        # The library also returns the previous year's date; keep this year's only.
        for start, *_ in lunar.ramadan_beginning_dates(year):
            if start.year != year:
                continue
            eid = min(
                (d for d in eid_days["eid_al_fitr"] if d > start), default=start + timedelta(30)
            )
            rows.append(
                (year, "ramadan", start + timedelta(1), eid - timedelta(1),
                 "holidays Islamic calendar + 1 day", "ASSUMPTION")
            )  # fmt: skip
        dashami = next((date.fromisoformat(d) for d in DASHAMI if d.startswith(str(year))), None)
        if dashami:
            rows.append(
                (year, "durga_puja", dashami - timedelta(3), dashami, "entered by hand",
                 "ASSUMPTION")
            )  # fmt: skip
        rows.append(
            (year, "pohela_boishakh", date(year, 4, 14), date(year, 4, 14),
             "Bangla calendar (fixed date)", "PUBLIC_DATASET")
        )  # fmt: skip
        rows.append(
            (year, "wedding", date(year, 12, 1), date(year + 1, 2, monthrange(year + 1, 2)[1]),
             "winter wedding season Dec-Feb", "ASSUMPTION")
        )  # fmt: skip
    return pl.DataFrame(
        rows, schema=["year", "festival", "start", "end", "source", "tag"], orient="row"
    ).sort("start", "festival")


def _days(start: date, end: date) -> Iterable[date]:
    return (start + timedelta(i) for i in range((end - start).days + 1))


def monthly_features(events: pl.DataFrame, first: int = 2015, last: int = 2027) -> pl.DataFrame:
    """Days of each festival in each month, and days of the two-week run-up to an Eid."""
    active: dict[str, set[date]] = {name: set() for name in FESTIVALS}
    build_up: set[date] = set()
    for _, festival, start, end, _, _ in events.iter_rows():
        active[festival].update(_days(start, end))
        if festival.startswith("eid_"):
            build_up.update(_days(start - timedelta(EID_BUILD_UP_DAYS), start - timedelta(1)))
    active["wedding"].update(_days(date(first, 1, 1), date(first, 2, monthrange(first, 2)[1])))
    rows = []
    for year in range(first, last + 1):
        for month in range(1, 13):
            days = set(_days(date(year, month, 1), date(year, month, monthrange(year, month)[1])))
            rows.append(
                {"month": date(year, month, 1)}
                | {f"{name}_days": len(days & active[name]) for name in FESTIVALS}
                | {"pre_eid_days": len(days & build_up)}
            )
    return pl.DataFrame(rows).with_columns(pl.lit("ASSUMPTION").alias("source_label"))
