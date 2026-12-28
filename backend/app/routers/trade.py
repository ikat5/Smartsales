"""Lane B: trade endpoints. Registered in app.main; add routes here, logic in app/trade/."""
from dataclasses import replace
from datetime import datetime

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.clock import now
from app.db import get_engine
from app.report_frame import ReportQuery, fetch, report_defaults, report_query, respond
from app.security import CompanyCtx, assert_own_dealer, company, company_for, create_user, writable_company
from app.trade import cash_api, dealers, inbox_api, sales
from app.trade.company_api import router as company_router
from app.trade.company_orders_api import router as company_orders_router
from app.trade.attendance_api import router as attendance_router
from app.trade.day_plan_api import router as day_plan_router
from app.trade.dealer_accounts_api import router as dealer_accounts_router
from app.trade.dealer_map_router import router as dealer_map_router
from app.trade.delivery_router import router as delivery_router
from app.trade.emergencies_api import router as emergencies_router
from app.trade.live_api import router as live_router
from app.trade.missed_api import router as missed_router
from app.trade.morning_api import router as morning_router
from app.trade.ops_api import router as ops_router
from app.trade.liftings_api import router as liftings_router
from app.trade.people_api import router as people_router
from app.trade.reports_router import reports_router
from app.trade.supply_api import router as supply_router
from app.trade.territory_api import router as territory_router

router = APIRouter(prefix="/trade", tags=["trade"])
router.include_router(inbox_api.router)
router.include_router(liftings_router)  # B2
router.include_router(cash_api.router)  # B3
router.include_router(delivery_router)  # B5
router.include_router(attendance_router)  # when the dealer's salesmen started, ended and left the market
router.include_router(day_plan_router)  # the dealer's daily plan, and what shops owe
router.include_router(missed_router)  # missed shops, doubtful visits, days off
router.include_router(live_router)  # the own salesmen now, on the map
router.include_router(ops_router)  # stock, returns, day closings, shop accounts
router.include_router(morning_router)  # morning goods, balanced books, suggestions
router.include_router(company_orders_router)  # the dealer buys from the company
router.include_router(dealer_accounts_router)  # what dealers owe the company, payments, credit
router.include_router(territory_router)  # which dealer serves which area, and the company's holidays
router.include_router(emergencies_router)  # a salesman cannot go on
router.include_router(people_router)  # the company removes a dealer, a salesman or a shop
router.include_router(company_router)  # prices, receipts, all dealers, who did what
router.include_router(dealer_map_router)  # B7: dealer supply map
router.include_router(reports_router)  # B6
router.include_router(supply_router)  # who supplies whom, for the maps


@router.get("/reports/sr-orders")
def sr_orders(q: ReportQuery = Depends(report_defaults(days=1, group="person")), c: CompanyCtx = Depends(company)):
    """Order value per SR and the market each SR visits, today by default. An SR without an order shows 0."""
    with get_engine().connect() as conn:
        rows = [fetch(conn, sql, c.id, q) for sql in (sales.ORDERED_SQL, sales.NO_ORDER_SQL)]
    rows = [r for r in rows if not r.empty] or rows[:1]
    return respond(sales.SR_ORDERS, pd.concat(rows, ignore_index=True), q)


@router.get("/reports/products-ordered")
def products_ordered(q: ReportQuery = Depends(report_defaults(days=1)), c: CompanyCtx = Depends(company)):
    """Most-ordered products, today by default."""
    with get_engine().connect() as conn:
        return respond(sales.PRODUCTS, fetch(conn, sales.ORDERED_SQL, c.id, q), q)


@router.get("/reports/top-sellers")
def top_sellers(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(company)):
    """First, second and third product of every route. Always per route: `group` is not used.

    Ranked before the search, so a product that is found keeps its real place."""
    with get_engine().connect() as conn:
        lines = fetch(conn, sales.ORDERED_SQL, c.id, q)
    return respond(sales.TOP_SELLERS, sales.top_sellers(lines), replace(q, group="overall"))


@router.get("/reports/failed-pushes")
def failed_pushes(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(company)):
    """Products SRs tried to sell and could not, with the number of different shops that refused each."""
    with get_engine().connect() as conn:
        return respond(sales.FAILED_PUSHES, fetch(conn, sales.FAILED_SQL, c.id, q), q)


class DealerIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=200)
    area: str | None = Field(None, max_length=120)
    phone: str | None = Field(None, max_length=32)
    address: str | None = Field(None, max_length=500)

    def params(self, cid) -> dict:
        return {"cid": cid, "code": self.code, "name": self.name, "area": self.area or None,
                "phone": dealers.contact_phone(self.phone), "address": self.address or None}


def _dealer(conn, cid, dealer_id: int) -> dict:
    d = dealers.one_dealer(conn, cid, dealer_id)
    if d is None:
        raise HTTPException(404, "Dealer not found.")
    return d


@router.get("/dealers")
def list_dealers(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        return dealers.all_dealers(conn, c.id)


@router.get("/dealers/{dealer_id}")
def get_dealer(dealer_id: int, c: CompanyCtx = Depends(company_for("company_user", "dealer"))):
    """Management reads any dealer of the company; a dealer reads only its own profile."""
    assert_own_dealer(c.principal, dealer_id)
    with get_engine().connect() as conn:
        return _dealer(conn, c.id, dealer_id)


@router.post("/dealers", status_code=201)
def add_dealer(body: DealerIn, c: CompanyCtx = Depends(writable_company)):
    try:
        with get_engine().begin() as conn:
            new = conn.execute(text("""insert into dealers (company_id, code, name, area, phone, address, source_tag)
                                       values (:cid, :code, :name, :area, :phone, :address, 'real') returning id"""),
                               body.params(c.id)).scalar()
            return _dealer(conn, c.id, new)
    except IntegrityError:
        raise HTTPException(409, f"Dealer code {body.code} already exists.")


@router.put("/dealers/{dealer_id}")
def edit_dealer(dealer_id: int, body: DealerIn, c: CompanyCtx = Depends(writable_company)):
    try:
        with get_engine().begin() as conn:
            conn.execute(text("""update dealers set code = :code, name = :name, area = :area, phone = :phone,
                                 address = :address where company_id = :cid and id = :id"""),
                         {**body.params(c.id), "id": dealer_id})
            return _dealer(conn, c.id, dealer_id)
    except IntegrityError:
        raise HTTPException(409, f"Dealer code {body.code} already exists.")


class MarketsIn(BaseModel):
    market_ids: list[int] = Field(max_length=1000)


@router.put("/dealers/{dealer_id}/markets")
def set_dealer_markets(dealer_id: int, body: MarketsIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        _dealer(conn, c.id, dealer_id)
        try:
            dealers.set_markets(conn, c.id, dealer_id, body.market_ids, at, c.principal.user_id)
        except ValueError as e:
            raise HTTPException(422, str(e))
        return _dealer(conn, c.id, dealer_id)


class LoginIn(BaseModel):
    phone: str
    password: str


@router.post("/dealers/{dealer_id}/login", status_code=201)
def add_dealer_login(dealer_id: int, body: LoginIn, c: CompanyCtx = Depends(writable_company)):
    try:
        with get_engine().begin() as conn:
            _dealer(conn, c.id, dealer_id)
            create_user(conn, None, body.password, "dealer", c.id, phone=body.phone, dealer_id=dealer_id)
            return _dealer(conn, c.id, dealer_id)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except IntegrityError:
        raise HTTPException(409, "A user with that mobile number already exists.")
