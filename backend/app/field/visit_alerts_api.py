"""C6 endpoints: the company's planned visit time and tolerance, and visit time against orders. Mounted under /field."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.db import get_engine
from app.field import visit_alerts as va
from app.report_frame import Column, Report, ReportQuery, fetch, report_query, respond
from app.security import CompanyCtx, company_for, writable_company

router = APIRouter(tags=["field"])
MANAGER = Depends(company_for("company_user"))


class VisitTimeIn(BaseModel):
    planned_visit_min: float = Field(gt=0, le=480)
    visit_tolerance_min: float = Field(ge=0, le=480)


@router.get("/settings/visit-time")
def get_visit_time(c: CompanyCtx = MANAGER):
    with get_engine().connect() as conn:
        planned, tolerance = va.company_visit_settings(conn, c.id)
        own = conn.execute(text("select profile->'planned_visit_min' is not null or profile->'visit_tolerance_min' is not null from companies where id = :c"),
                           {"c": c.id}).scalar()
    return {"planned_visit_min": planned, "visit_tolerance_min": tolerance, "default": not own}


@router.put("/settings/visit-time")
def put_visit_time(body: VisitTimeIn, c: CompanyCtx = Depends(writable_company)):
    try:
        with get_engine().begin() as conn:
            va.save_visit_settings(conn, c.id, body.planned_visit_min, body.visit_tolerance_min)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return body


VISIT_TIME = Report("visit-time", measures=[Column("visits", "Visits", "number"), Column("minutes", "Avg minutes per visit", "number", "mean"),
                                           Column("order_value", "Order value", "money"),
                                           Column("value_per_visit", "Order value per visit", "money", "mean")])


@router.get("/reports/visit-time")
def visit_time_report(q: ReportQuery = Depends(report_query), c: CompanyCtx = MANAGER):
    with get_engine().connect() as conn:
        return respond(VISIT_TIME, fetch(conn, va.REPORT_SQL, c.id, q), q)
