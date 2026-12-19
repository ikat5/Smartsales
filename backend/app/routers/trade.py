"""Lane B: trade endpoints. Registered in app.main; add routes here, logic in app/trade/."""
from dataclasses import replace

import pandas as pd
from fastapi import APIRouter, Depends

from app.db import get_engine
from app.report_frame import ReportQuery, fetch, report_defaults, report_query, respond
from app.routers.alerts import management
from app.security import CompanyCtx
from app.trade import sales

router = APIRouter(prefix="/trade", tags=["trade"])


@router.get("/reports/sr-orders")
def sr_orders(q: ReportQuery = Depends(report_defaults(days=1, group="person")), c: CompanyCtx = Depends(management)):
    """Order value per SR and the market each SR visits, today by default. An SR without an order shows 0."""
    with get_engine().connect() as conn:
        rows = [fetch(conn, sql, c.id, q) for sql in (sales.ORDERED_SQL, sales.NO_ORDER_SQL)]
    rows = [r for r in rows if not r.empty] or rows[:1]
    return respond(sales.SR_ORDERS, pd.concat(rows, ignore_index=True), q)


@router.get("/reports/products-ordered")
def products_ordered(q: ReportQuery = Depends(report_defaults(days=1)), c: CompanyCtx = Depends(management)):
    """Most-ordered products, today by default."""
    with get_engine().connect() as conn:
        return respond(sales.PRODUCTS, fetch(conn, sales.ORDERED_SQL, c.id, q), q)


@router.get("/reports/top-sellers")
def top_sellers(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(management)):
    """First, second and third product of every route. Always per route: `group` is not used.

    Ranked before the search, so a product that is found keeps its real place."""
    with get_engine().connect() as conn:
        lines = fetch(conn, sales.ORDERED_SQL, c.id, q)
    return respond(sales.TOP_SELLERS, sales.top_sellers(lines), replace(q, group="overall"))


@router.get("/reports/failed-pushes")
def failed_pushes(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(management)):
    """Products SRs tried to sell and could not, with the number of different shops that refused each."""
    with get_engine().connect() as conn:
        return respond(sales.FAILED_PUSHES, fetch(conn, sales.FAILED_SQL, c.id, q), q)
