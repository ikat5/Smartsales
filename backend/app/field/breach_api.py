"""Geo-fence breaches (lane C, ticket C5): the ping opens and closes one `geofence_exit` alert per breach (FR-GEO-03),
and the breach report (RPT-12) reads those alerts.

Open/close is decided from the SR's stored pings of the day by `find_breaches`, never from the one ping alone. The open
breach is the alert whose `detail` has no `returned_at`. A transaction advisory lock per SR serialises two pings that
arrive together, so the second sees the first one's alert and writes nothing twice."""
from datetime import date, datetime, time

from fastapi import APIRouter, Depends
from sqlalchemy import text

from app.alerts import write_alert
from app.clock import DHAKA
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.breach import find_breaches
from app.report_frame import Column, Report, ReportQuery, fetch, market_region, report_defaults, respond
from app.security import CompanyCtx, company_for

router = APIRouter(tags=["field"])  # included by routers/field.py, which adds the /field prefix

# a dealer may put a shop of another market on the list; that day the salesman has to leave the market, so no alert
MARKET_SQL = """select k.id, (k.fence is not null and not exists (select 1 from sr_day_shops z join routes r on r.id = z.route_id
                       where z.salesman_id = a.salesman_id and z.day = a.day and r.market_id <> k.id)) has_fence, k.work_start, k.work_end,
                       exists (select 1 from attendance t where t.salesman_id = a.salesman_id and t.day = a.day and not st_covers(k.fence, t.point)) from_office
                from sr_assignments a join markets k on k.id = a.market_id and k.company_id = a.company_id
                where a.company_id = :cid and a.salesman_id = :sid and a.day = :day"""
PINGS_SQL = """select p.ts, st_covers(k.fence, p.point) inside from location_pings p, markets k
               where k.id = :mid and k.company_id = :cid and p.company_id = :cid and p.salesman_id = :sid
               and p.ts between :lo and :hi order by p.ts, p.id"""
OPEN_SQL = """select id from alerts where company_id = :cid and salesman_id = :sid and day = :day and kind = 'geofence_exit'
              and detail->>'returned_at' is null order by id desc limit 1"""
# the route of the shop the SR visited last today; none before the first visit
ROUTE_SQL = """select rs.route_id from visits v join route_shops rs on rs.shop_id = v.shop_id and rs.company_id = v.company_id
               join routes r on r.id = rs.route_id and r.market_id = :mid
               where v.company_id = :cid and v.salesman_id = :sid and v.visit_ts between :lo and :hi
               order by v.visit_ts desc, rs.route_id limit 1"""


def sync_breach(conn, company_id, salesman_id: int, day: date, at: datetime, tag: str, all_day: bool = False) -> None:
    """Call once after an in-hours ping is stored, in the same transaction. A market without a fence does nothing here;
    the breach report says so. Only points up to `at` count, so late points can be replayed in order. `all_day` ignores the working hours (demo mode)."""
    conn.execute(text("select pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"breach:{company_id}:{salesman_id}"})
    p = dict(cid=company_id, sid=salesman_id, day=day, lo=datetime.combine(day, time.min, DHAKA), hi=at)
    m = conn.execute(text(MARKET_SQL), p).mappings().first()
    if m is None or not m["has_fence"]:
        return
    pings = [(r["ts"], bool(r["inside"])) for r in conn.execute(text(PINGS_SQL), p | dict(mid=m["id"])).mappings()]
    while m["from_office"] and pings and not pings[0][1]:  # the way from the dealer's office to the market: nobody left what they had not reached
        pings.pop(0)
    start = m["work_start"] or time.fromisoformat(get_erp_config()["work_start"].value)
    found, _ = find_breaches(pings, time.min, time.max) if all_day else find_breaches(pings, start, m["work_end"] or time.max)
    out = bool(found) and found[-1].open_at_close
    open_id = conn.execute(text(OPEN_SQL), p).scalar()
    if out and open_id is None:
        route = conn.execute(text(ROUTE_SQL), p | dict(mid=m["id"])).scalar()
        write_alert(conn, company_id, "geofence_exit", ts=found[-1].start, source_tag=tag, salesman_id=salesman_id,
                    market_id=m["id"], route_id=route)
    elif not out and open_id is not None:
        conn.execute(text("update alerts set detail = detail || jsonb_build_object('returned_at', cast(:t as text)) where id = :id"),
                     dict(t=at.isoformat(), id=open_id))


# One row per breach. A breach still open is closed at the market's work end, or now when that is later or unknown.
REPORT_SQL = f"""
    select g.day, g.salesman_id sr_id, m.name sr, m.phone sr_phone, g.market_id, k.name market,
           {market_region("g.market_id", "g.company_id")} region, r.name route,
           to_char(g.ts at time zone 'Asia/Dhaka', 'HH24:MI') time_out,
           coalesce(to_char(g.back at time zone 'Asia/Dhaka', 'HH24:MI'), 'Not back') time_back,
           1 breaches, greatest(0, round(extract(epoch from
               coalesce(g.back, least((g.day + k.work_end) at time zone 'Asia/Dhaka', now())) - g.ts) / 60))::float minutes,
           g.source_tag
    from (select a.*, (a.detail->>'returned_at')::timestamptz back from alerts a
          where a.company_id = :cid and a.kind = 'geofence_exit' and a.day between :date_from and :date_to) g
    left join salesmen m on m.id = g.salesman_id and m.company_id = g.company_id
    left join markets k on k.id = g.market_id and k.company_id = g.company_id
    left join routes r on r.id = g.route_id and r.company_id = g.company_id"""
BREACHES = Report("breaches", keys=[Column("day", "Day", "date"), Column("route", "Route"), Column("time_out", "Time out"),
                                    Column("time_back", "Time back")],
                  measures=[Column("breaches", "Breaches", "number"), Column("minutes", "Minutes", "number")])
NO_FENCE_SQL = """select distinct k.name from sr_assignments a join markets k on k.id = a.market_id and k.company_id = a.company_id
                  where a.company_id = :cid and a.day between :f and :t and k.fence is null order by 1"""


@router.get("/reports/breaches")
def breach_report(q: ReportQuery = Depends(report_defaults(group="person")), c: CompanyCtx = Depends(company_for("company_user"))):
    with get_engine().connect() as conn:
        out = respond(BREACHES, fetch(conn, REPORT_SQL, c.id, q), q)
        unfenced = conn.execute(text(NO_FENCE_SQL), dict(cid=c.id, f=q.date_from, t=q.date_to)).scalars().all()
    if isinstance(out, dict):  # the CSV has no room for a note
        warn = find_breaches([], time.min, time.max, has_fence=False)[1][0]
        out["warnings"] = [f"{name}: {warn}" for name in unfenced]
    return out
