"""Lane C: field force endpoints. Registered in app.main; add routes here, logic in app/field/."""
from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.field.attendance import attendance_of, check_in_sr, today_market
from app.report_frame import Column, Report, ReportQuery, fetch, report_query, respond
from app.security import CompanyCtx, company_for

router = APIRouter(prefix="/field", tags=["field"])


class CheckInIn(BaseModel):
    """The phone sends where it is; who and when come from the token and the server clock (a mandatory location)."""
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


@router.get("/sr/today")
def sr_today(c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    sid, day = c.principal.salesman_id, today(at)
    with get_engine().connect() as conn:
        m, a = today_market(conn, c.id, sid, day), attendance_of(conn, c.id, sid, day)
        name = conn.execute(text("select name from salesmen where id = :s and company_id = :c"), {"s": sid, "c": c.id}).scalar()
    return {"day": day, "name": name, "market": m["name"] if m else None, "attendance": a}


@router.post("/sr/check-in")
def sr_check_in(body: CheckInIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return check_in_sr(conn, c.id, c.principal.salesman_id, body.lon, body.lat, at, today(at),
                           "simulated" if c.is_demo else "real")


# RPT-13 on-time arrival and RPT-14 attendance: one row per assigned SR-day, so absent = assigned - present.
ATTENDANCE_SQL = """
    select a.day, a.salesman_id sr_id, m.name sr, m.phone sr_phone, a.market_id, k.name market,
           (select mode() within group (order by d.name) from routes r
              join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id
              join admin_units u on u.id = s.union_or_ward_id join admin_units d on d.id = u.district_id
              where r.market_id = a.market_id and r.company_id = a.company_id) region,
           1 assigned, (t.salesman_id is not null)::int present, coalesce(t.status = 'on_time', false)::int on_time,
           coalesce(t.status = 'late', false)::int late, coalesce(t.source_tag, a.source_tag) source_tag
    from sr_assignments a
    join salesmen m on m.id = a.salesman_id and m.company_id = a.company_id
    join markets k on k.id = a.market_id and k.company_id = a.company_id
    left join attendance t on t.salesman_id = a.salesman_id and t.day = a.day
    where a.company_id = :cid and a.day between :date_from and :date_to"""
ATTENDANCE = Report("attendance", measures=[Column("assigned", "Assigned days", "number"), Column("present", "Present", "number"),
                                            Column("on_time", "On time", "number"), Column("late", "Late", "number")])


@router.get("/reports/attendance")
def attendance_report(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(company_for("company_user"))):
    with get_engine().connect() as conn:
        return respond(ATTENDANCE, fetch(conn, ATTENDANCE_SQL, c.id, q), q)
