"""Alerts for management (NFR-06, NFR-08). The lanes call write_alert(); the bell and the alert report read them."""
import json
from datetime import date, datetime

from sqlalchemy import text

from app.clock import DHAKA
from app.models import SOURCE_TAGS
from app.report_frame import market_region

KINDS = {  # kind: label. The comment names the `detail` keys the bell shows, all optional.
    "geofence_exit": "Left the market",        # returned_at (ISO time)
    "late_arrival": "Late arrival",            # minutes_late
    "on_time_arrival": "On-time arrival",
    "work_ended": "Finished work",             # resumed_at (ISO time) when the SR started again
    "visit_short": "Short visit",              # shop, minutes, planned_min
    "visit_long": "Long visit",                # shop, minutes, planned_min
    "failed_push": "Failed push",              # count (products the SR could not sell that day)
    "high_wastage": "High wastage",            # pct
    "problem_report": "Problem on the way",    # what (a type of trade/emergencies.py), note, emergency (its id)
    "phone_incident": "Phone or network problem",  # what (phone|network|other), note
    "shop_request": "New shop request",        # shop
    "shop_missed": "Shop missed again",        # shop, days
}


# A dealer watches the hours of the own salesmen (page /dealer/attendance), so the company is not told about them.
HOURS_KINDS = ("geofence_exit", "late_arrival", "on_time_arrival", "work_ended")
NOT_THE_DEALERS = f"""not (a.kind in {HOURS_KINDS} and exists (select 1 from salesmen w where w.id = a.salesman_id and w.dealer_id is not null))"""


def write_alert(conn, company_id, kind: str, *, ts: datetime, source_tag: str, salesman_id: int | None = None,
                market_id: int | None = None, route_id: int | None = None, detail: dict | None = None) -> int:
    """Store one alert and return its id. `ts` is the server's time of the event; its day is the Bangladesh date."""
    if kind not in KINDS:
        raise ValueError(f"Unknown alert kind '{kind}'. Known kinds: {', '.join(KINDS)}.")
    if source_tag not in SOURCE_TAGS:
        raise ValueError(f"source_tag must be one of {SOURCE_TAGS}")
    if ts.tzinfo is None:
        raise ValueError("ts needs a time zone")
    return conn.execute(text("""insert into alerts (company_id, day, ts, kind, salesman_id, market_id, route_id, detail,
                                source_tag) values (:cid, :day, :ts, :kind, :sr, :market, :route, cast(:detail as jsonb),
                                :tag) returning id"""),
                        dict(cid=company_id, day=ts.astimezone(DHAKA).date(), ts=ts, kind=kind, sr=salesman_id,
                             market=market_id, route=route_id, detail=json.dumps(detail or {}), tag=source_tag)).scalar()


def list_alerts(conn, company_id, *, day: date | None = None, kind: str | None = None, salesman_id: int | None = None,
                market_id: int | None = None, limit: int = 50) -> list[dict]:
    """Newest first."""
    rows = conn.execute(text(f"""
        select a.id, a.day, a.ts, a.kind, a.detail, a.seen_at, a.source_tag, a.salesman_id, a.market_id, a.route_id,
               m.name sr, m.phone sr_phone, k.name market, r.name route
        from alerts a
        left join salesmen m on m.id = a.salesman_id and m.company_id = a.company_id
        left join markets k on k.id = a.market_id and k.company_id = a.company_id
        left join routes r on r.id = a.route_id and r.company_id = a.company_id
        where a.company_id = :cid and {NOT_THE_DEALERS}
          and (cast(:day as date) is null or a.day = :day)
          and (cast(:kind as text) is null or a.kind = :kind)
          and (cast(:sr as integer) is null or a.salesman_id = :sr)
          and (cast(:market as integer) is null or a.market_id = :market)
        order by a.day desc, a.ts desc, a.id desc limit :limit"""),
                        dict(cid=company_id, day=day, kind=kind, sr=salesman_id, market=market_id, limit=limit))
    return [dict(r) for r in rows.mappings()]


def unread_count(conn, company_id) -> int:
    return conn.execute(text(f"select count(*) from alerts a where a.company_id = :cid and a.seen_at is null and {NOT_THE_DEALERS}"),
                        {"cid": company_id}).scalar()


def mark_seen(conn, company_id, at: datetime, *, ids: list[int] | None = None, up_to_id: int | None = None) -> int:
    """Mark these alerts, or every alert up to `up_to_id`, as seen. Marking again keeps the first time."""
    return conn.execute(text("""update alerts set seen_at = :at where company_id = :cid and seen_at is null
                                and (id = any(:ids) or id <= :up_to)"""),
                        dict(at=at, cid=company_id, ids=ids or [], up_to=up_to_id or 0)).rowcount


# One row per alert, with the names the report frame groups and searches by. An alert has no shop: its market's region.
REPORT_SQL = f"""
    select a.day, a.kind, 1 as alerts, (a.seen_at is null)::int as unread, a.source_tag,
           a.salesman_id sr_id, m.name sr, m.phone sr_phone, a.market_id, k.name market,
           {market_region("a.market_id", "a.company_id")} region
    from alerts a
    left join salesmen m on m.id = a.salesman_id and m.company_id = a.company_id
    left join markets k on k.id = a.market_id and k.company_id = a.company_id
    where a.company_id = :cid and a.day between :date_from and :date_to and {NOT_THE_DEALERS}"""
