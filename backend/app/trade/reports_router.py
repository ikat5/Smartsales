"""B6 trade report endpoints: primary vs secondary sales (RPT-06) and returns (RPT-10)."""
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query

from app.clock import today
from app.db import get_engine
from app.report_frame import DEFAULT_DAYS, fetch
from app.security import CompanyCtx, company
from app.trade import reports

reports_router = APIRouter()


def _date_window(date_from: date | None, date_to: date | None, now: date, days: int = DEFAULT_DAYS) -> tuple[date, date]:
    end = date_to or (max(now, date_from) if date_from else now)
    return date_from or end - timedelta(days=days - 1), end


def _pvs_query(
    date_from: date | None = None,
    date_to: date | None = None,
    q: str = Query("", max_length=100),
    group: reports.PrimarySecondaryGroup = "day",
    format: Literal["json", "csv"] = "json",
    now: date = Depends(today),
) -> reports.PrimarySecondaryQuery:
    start, end = _date_window(date_from, date_to, now)
    return reports.PrimarySecondaryQuery(start, end, q, group, format)


def _returns_query(
    date_from: date | None = None,
    date_to: date | None = None,
    q: str = Query("", max_length=100),
    group: reports.ReturnsGroup = "reason",
    format: Literal["json", "csv"] = "json",
    now: date = Depends(today),
) -> reports.ReturnsQuery:
    start, end = _date_window(date_from, date_to, now)
    return reports.ReturnsQuery(start, end, q, group, format)


@reports_router.get("/reports/primary-vs-secondary")
def primary_vs_secondary(q: reports.PrimarySecondaryQuery = Depends(_pvs_query), c: CompanyCtx = Depends(company)):
    """Primary (lifting) sales next to secondary (delivered) sales by day, week, product, dealer or overall."""
    with get_engine().connect() as conn:
        primary_df = fetch(conn, reports.PRIMARY_SQL, c.id, q)
        secondary_df = fetch(conn, reports.SECONDARY_SQL, c.id, q)
    return reports.respond_primary_vs_secondary(primary_df, secondary_df, q)


@reports_router.get("/reports/returns")
def returns_report(q: reports.ReturnsQuery = Depends(_returns_query), c: CompanyCtx = Depends(company)):
    """Returns by shop, product, reason, person, area, region or overall, with counts and value."""
    with get_engine().connect() as conn:
        df = fetch(conn, reports.RETURNS_SQL, c.id, q)
    return reports.respond_returns(df, q)
