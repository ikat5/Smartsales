"""One row per day in `calendar_days`: worked out from `calendar_events`, config/calendar_bd.yaml and config/erp.yaml, so nobody types it in per order.

A moon date that is still expected can be confirmed by the platform admin (`confirm`); all days are then worked out again."""
from datetime import date, timedelta
from functools import lru_cache

import yaml
from sqlalchemy import text

from app.config import CONFIG_DIR
from app.erp_config import get_erp_config

MOON = ("eid_ul_fitr", "eid_ul_adha", "durga_puja_bijoya_dashami")
FESTIVALS = (*MOON, "pohela_boishakh")
SEASONS = ("summer", "rainy", "autumn", "late_autumn", "winter", "spring")  # two Bengali months each, from Boishakh
CLIMATE = {12: "winter", 1: "winter", 2: "winter", 3: "summer", 4: "summer", 5: "summer", 6: "monsoon", 7: "monsoon", 8: "monsoon", 9: "monsoon", 10: "autumn", 11: "autumn"}
NEAR = 45  # a date that is still expected makes the days this near to it unconfirmed


@lru_cache
def national() -> dict[str, dict]:
    return yaml.safe_load((CONFIG_DIR / "calendar_bd.yaml").read_text(encoding="utf-8"))["national_holidays"]["days"]


def bengali(day: date) -> tuple[int, int, int]:
    """(year, month, day) in the calendar of Bangladesh as revised in 2019: 1 Boishakh is 14 April, six months of 31 days, then 30, Falgun 29 or 30."""
    start = date(day.year if (day.month, day.day) >= (4, 14) else day.year - 1, 4, 14)
    leap = (date(start.year + 1, 3, 1) - date(start.year + 1, 2, 28)).days == 2
    left = (day - start).days
    for month, length in enumerate((31,) * 6 + (30,) * 4 + (30 if leap else 29, 30), 1):
        if left < length:
            break
        left -= length
    return start.year - 593, month, left + 1


def day_row(day: date, events: dict[str, list[tuple[date, str]]], periods: dict[str, list[int]], fixed: dict[str, dict]) -> dict:
    """`events`: festival -> [(day, status)] of all years. A festival without a date in the year of `day` gives an empty flag, not "no"."""
    def in_period(key: str) -> bool | None:
        if not any(d.year == day.year for d, _ in events.get(key, [])):
            return None
        before, after = periods[key]
        return any(d - timedelta(days=before) <= day <= d + timedelta(days=after) for d, _ in events[key])

    def either(a, b):
        return True if a or b else None if a is None or b is None else False
    to, since, sure = {}, {}, True
    for key, dates in events.items():
        ahead, behind = [(d - day).days for d, _ in dates if d >= day], [(day - d).days for d, _ in dates if d <= day]
        if ahead:
            to[key] = min(ahead)
        if behind:
            since[key] = min(behind)
        sure = sure and not any(st == "expected" and abs((d - day).days) <= NEAR for d, st in dates)
    y, m, d = bengali(day)
    iso = day.isocalendar()
    ramadan = None if not any(e.year == day.year for e, _ in events.get("eid_ul_fitr", [])) else any(0 < (e - day).days <= periods["ramadan"][0] for e, _ in events["eid_ul_fitr"])
    names = [h["name"] for h in fixed.values() if h["month_day"] == f"{day:%m-%d}" and day.year >= h.get("from_year", 0)]
    names += [n for k, n in (("eid_ul_fitr", "Eid-ul-Fitr"), ("eid_ul_adha", "Eid-ul-Adha"), ("durga_puja_bijoya_dashami", "Durga Puja")) if any(e == day for e, _ in events.get(k, []))]
    return dict(day=day, year=day.year, month=day.month, iso_year=iso.year, iso_week=iso.week, weekday=day.weekday(), weekend=day.weekday() in (4, 5),
                bn_year=y, bn_month=m, bn_day=d, season=SEASONS[(m - 1) // 2], climate=CLIMATE[day.month], ramadan=ramadan,
                eid=either(in_period("eid_ul_fitr"), in_period("eid_ul_adha")), pohela_boishakh=in_period("pohela_boishakh"), durga_puja=in_period("durga_puja_bijoya_dashami"),
                holiday=", ".join(names) or None, days_to=to, days_since=since, confirmed=sure, source_tag="real" if sure else "estimated")


def refresh(conn) -> int:
    """Work out every day from the first to the last year that has events."""
    from app.models import CalendarDay
    events: dict[str, list] = {}
    for r in conn.execute(text("select event_key, start_date, status from calendar_events where event_key = any(:k) order by start_date"), {"k": list(FESTIVALS)}):
        events.setdefault(r.event_key, []).append((r.start_date, r.status))
    if not events:
        return 0
    days = [d for x in events.values() for d, _ in x]
    first, last = date(min(days).year, 1, 1), date(max(days).year, 12, 31)
    rows = [day_row(first + timedelta(days=i), events, get_erp_config()["festival_periods"].value, national()) for i in range((last - first).days + 1)]
    conn.execute(text("delete from calendar_days"))
    conn.execute(CalendarDay.__table__.insert(), rows)
    return len(rows)


def ensure(conn) -> None:
    if not conn.execute(text("select 1 from calendar_days limit 1")).scalar():
        conn.execute(text("select pg_advisory_xact_lock(hashtext('calendar_days'))"))
        if not conn.execute(text("select 1 from calendar_days limit 1")).scalar():
            refresh(conn)


def moon_dates(conn) -> list[dict]:
    return [dict(r) for r in conn.execute(text("select event_key, start_date as day, status, source from calendar_events where event_key = any(:k) order by start_date desc, event_key"), {"k": list(MOON)}).mappings()]


def confirm(conn, key: str, day: date, who: str) -> None:
    """The moon was seen: write the real date of that year. Raises ValueError when there is nothing to confirm."""
    # shortcut: loading config/calendar_bd.yaml again (etl.calendar) replaces this date; write it there too
    old = conn.execute(text("select id, start_date from calendar_events where event_key = :k and extract(year from start_date) = :y order by abs(start_date - cast(:d as date)) limit 1 for update"),
                       {"k": key, "y": day.year, "d": day}).first()
    if key not in MOON or old is None:
        raise ValueError("There is no such festival in this year.")
    if abs((old.start_date - day).days) > 3:
        raise ValueError(f"The expected date is {old.start_date}. A moon date moves by 3 days at most.")
    note = f"confirmed by {who}"
    conn.execute(text("update calendar_events set start_date = :d, end_date = :d, status = 'observed', source_tag = 'real', source = :s where id = :i"), {"d": day, "s": note, "i": old.id})
    if key == "eid_ul_fitr":
        conn.execute(text("""update calendar_events set end_date = cast(:d as date) - 1, start_date = cast(:d as date) - 1 - (end_date - start_date), status = 'observed', source_tag = 'real', source = :s
            where event_key = 'ramadan_run_up' and end_date between cast(:o as date) - 5 and cast(:o as date)"""), {"d": day, "o": old.start_date, "s": note})
    refresh(conn)
