"""GPS tracking endpoints (lane C, ticket C4): the SR's ping, and management's live list and one SR's day.
NFR-04: only salesmen are tracked; a shop's phone is a contact and never read here."""
import logging
from datetime import date, datetime, time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.clock import DHAKA, now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.attendance import attendance_of, today_market
from app.field.breach_api import sync_breach
from app.field.tracking import drop_reason, phone_matches, route_adherence
from app.security import CompanyCtx, company_for

log = logging.getLogger(__name__)
router = APIRouter(tags=["field"])  # included by routers/field.py, which adds the /field prefix


class PingIn(BaseModel):
    """Where the phone is. The time is the server's, never the phone's (AGENTS.md rule 7)."""
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    accuracy: float | None = Field(None, ge=0, le=100_000)  # metres, as the browser reports it


def _span(day: date) -> dict:
    return dict(lo=datetime.combine(day, time.min, DHAKA), hi=datetime.combine(day, time.max, DHAKA))


HOURS_SQL = """select m.work_start, m.work_end from sr_assignments a join markets m on m.id = a.market_id and m.company_id = a.company_id
               where a.company_id = :cid and a.salesman_id = :sid and a.day = :day"""


@router.post("/sr/ping")
def sr_ping(body: PingIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    """Store the ping during working hours after check-in; otherwise accept and drop it, saying why (200, stored=false)."""
    sid, day, cfg = c.principal.salesman_id, today(at), get_erp_config()
    reply = dict(interval_s=cfg["ping_interval_s"].value)
    with get_engine().begin() as conn:
        hrs = conn.execute(text(HOURS_SQL), dict(cid=c.id, sid=sid, day=day)).mappings().first()
        why = drop_reason(at, attendance_of(conn, c.id, sid, day) is not None,
                          (hrs and hrs["work_start"]) or time.fromisoformat(cfg["work_start"].value), hrs and hrs["work_end"])
        if why:
            return reply | dict(stored=False, reason=why)
        tag = "simulated" if c.is_demo else "real"
        conn.execute(text("""insert into location_pings (company_id, salesman_id, ts, point, accuracy_m, source_tag)
                             values (:c, :s, :ts, st_setsrid(st_makepoint(:lon, :lat), 4326), :acc, :tag)"""),
                     dict(c=c.id, s=sid, ts=at, lon=body.lon, lat=body.lat, acc=body.accuracy, tag=tag))
        try:  # C5: an alerting bug must never lose the location point, so it runs in a savepoint
            with conn.begin_nested():
                sync_breach(conn, c.id, sid, day, at, tag)
        except Exception:
            log.exception("geofence breach detection failed for salesman %s; the ping is kept", sid)
    return reply | dict(stored=True, reason=None)


LIVE_SQL = """
    select m.id salesman_id, m.name, m.phone, k.name market, (a.salesman_id is not null) assigned,
           (t.salesman_id is not null) checked_in, p.ts last_ping_at, st_x(p.point) lon, st_y(p.point) lat,
           p.accuracy_m accuracy, p.source_tag,
           exists (select 1 from alerts g where g.company_id = m.company_id and g.salesman_id = m.id and g.day = :day
                   and g.kind = 'geofence_exit' and g.detail->>'returned_at' is null) outside_fence
    from salesmen m
    left join sr_assignments a on a.salesman_id = m.id and a.day = :day
    left join markets k on k.id = a.market_id and k.company_id = m.company_id
    left join attendance t on t.salesman_id = m.id and t.day = :day
    left join lateral (select ts, point, accuracy_m, source_tag from location_pings
                       where company_id = m.company_id and salesman_id = m.id and ts between :lo and :hi
                       order by ts desc limit 1) p on true
    where m.company_id = :cid order by m.name, m.id"""


@router.get("/live")
def live(q: str | None = None, c: CompanyCtx = Depends(company_for("company_user")), at: datetime = Depends(now)):
    """Today's SRs with their last ping. `q` searches every salesman of the company by mobile number, any format."""
    day = today(at)
    with get_engine().connect() as conn:
        rows = conn.execute(text(LIVE_SQL), dict(cid=c.id, day=day, **_span(day))).mappings().all()
    try:
        keep = [r for r in rows if phone_matches(r["phone"], q)] if q else [r for r in rows if r["assigned"] or r["last_ping_at"]]
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return {"day": day, "srs": [dict(r) for r in keep]}


PINGS_SQL = """select ts, st_x(point) lon, st_y(point) lat, accuracy_m accuracy, source_tag from location_pings
               where company_id = :cid and salesman_id = :sid and ts between :lo and :hi order by ts, id"""
VISITS_SQL = """select v.shop_id, s.name, v.visit_ts ts, st_x(s.geom) lon, st_y(s.geom) lat from visits v
                join shops s on s.id = v.shop_id where v.company_id = :cid and v.salesman_id = :sid
                and v.visit_ts between :lo and :hi order by v.visit_ts, v.id"""
PLAN_SQL = """select r.id route_id, rs.shop_id, s.name, st_x(s.geom) lon, st_y(s.geom) lat
              from routes r join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id
              join shops s on s.id = rs.shop_id where r.company_id = :cid and r.market_id = :mid order by r.id, rs.seq"""


@router.get("/live/{salesman_id}")
def sr_day(salesman_id: int, c: CompanyCtx = Depends(company_for("company_user")), at: datetime = Depends(now)):
    """One SR's day: the path by server receive time, visited shops in order, planned shops visited or missed."""
    day = today(at)
    p = dict(cid=c.id, sid=salesman_id, **_span(day))
    with get_engine().connect() as conn:
        sr = conn.execute(text("select id, name, phone from salesmen where id = :sid and company_id = :cid"), p).mappings().first()
        if sr is None:
            raise HTTPException(404, "No such salesman in your company.")
        m = today_market(conn, c.id, salesman_id, day)
        path = [dict(r) for r in conn.execute(text(PINGS_SQL), p).mappings()]
        visits = [dict(r) for r in conn.execute(text(VISITS_SQL), p).mappings()]
        plan = conn.execute(text(PLAN_SQL), dict(cid=c.id, mid=m["id"])).mappings().all() if m else []
    names = {r["shop_id"]: dict(r) for r in plan}
    routes: dict[int, list[int]] = {}
    for r in plan:
        routes.setdefault(r["route_id"], []).append(r["shop_id"])
    adherence = route_adherence(list(routes.values()), [v["shop_id"] for v in visits]) if m else None
    outside = set(adherence["outside"]) if adherence else set()
    return {"day": day, "sr": dict(sr), "market": m["name"] if m else None, "path": path,
            "visits": [v | dict(outside=v["shop_id"] in outside) for v in visits],
            "adherence": adherence and adherence | dict(
                missed=[{k: names[s][k] for k in ("shop_id", "name", "lon", "lat")} for s in adherence["missed"]],
                planned=len(adherence["planned"]), visited=len(adherence["visited"]), outside=len(outside))}
