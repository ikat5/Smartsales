"""Reports shared by all lanes, built on app.report_frame. Registered in app.main."""
from fastapi import APIRouter, Depends

from app.alerts import KINDS, REPORT_SQL
from app.db import get_engine
from app.report_frame import Column, Report, ReportQuery, fetch, report_query, respond
from app.routers.alerts import management
from app.security import CompanyCtx

router = APIRouter(prefix="/reports", tags=["reports"])

ALERTS = Report("alerts", keys=[Column("day", "Day", "date"), Column("kind", "Alert")],
                measures=[Column("alerts", "Alerts", "number"), Column("unread", "Unread", "number")])


@router.get("/alerts")
def alerts_report(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(management)):
    with get_engine().connect() as conn:
        df = fetch(conn, REPORT_SQL, c.id, q)
    return respond(ALERTS, df.assign(kind=df.kind.map(KINDS)), q)
