"""The dealer buys from the company. Mounted under /trade. The dealer and the company come from the token."""
from datetime import date, datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from app.clock import now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.security import CompanyCtx, company, writable_company
from app.trade import company_orders as orders
from app.trade.day_plan_api import DEALER, WRITER

router = APIRouter(tags=["trade"])


class LineIn(BaseModel):
    product_id: int
    cartons: int = Field(ge=1, le=100_000)


class AskIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[LineIn] = Field(min_length=1, max_length=500)
    note: str | None = Field(None, max_length=500)
    client_key: str = Field(min_length=8, max_length=64)


class AnswerLine(BaseModel):
    product_id: int
    cartons: int = Field(ge=0, le=100_000)


class DecideIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[AnswerLine] = Field(min_length=1, max_length=500)
    answer: str | None = Field(None, max_length=500)
    limit_ok: bool = False  # approve although the dealer goes over the credit limit
    expected_day: date | None = None  # when the goods should reach the dealer


class SendIn(BaseModel):
    day: date


@router.get("/dealer/buy")
def to_buy(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return orders.goods(conn, c.id, c.principal.dealer_id, at, today(at), *_policy())


def _policy() -> tuple[int, float]:
    cfg = get_erp_config()
    return int(cfg["buy_cover_days"].value), float(cfg["buy_safety_days"].value)


@router.get("/dealer/board")
def product_board(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """Demand against stock for every product, with the amounts and what to buy."""
    with get_engine().connect() as conn:
        return orders.board(conn, c.id, c.principal.dealer_id, at, today(at), *_policy())


@router.get("/dealer/company-orders")
def my_orders(c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return orders.of_dealer(conn, c.id, c.principal.dealer_id)


@router.post("/dealer/company-orders", status_code=201)
def ask(body: AskIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    wanted: dict[int, int] = {}
    for x in body.lines:
        wanted[x.product_id] = wanted.get(x.product_id, 0) + x.cartons
    with get_engine().begin() as conn:
        i = orders.ask(conn, c.id, c.principal.dealer_id, wanted, body.note or None, body.client_key, at, today(at), c.principal.user_id, "real")
        return next(x for x in orders.of_dealer(conn, c.id, c.principal.dealer_id) if x["id"] == i)


@router.post("/dealer/company-orders/{order_id}/cancel")
def cancel(order_id: int, c: CompanyCtx = WRITER):
    with get_engine().begin() as conn:
        orders.cancel(conn, c.id, c.principal.dealer_id, order_id)
    return {"ok": True}


@router.get("/company-orders")
def all_orders(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        return orders.of_company(conn, c.id)


@router.post("/company-orders/{order_id}/decide")
def decide(order_id: int, body: DecideIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        orders.decide(conn, c.id, order_id, {x.product_id: x.cartons for x in body.lines}, body.answer or None, at, c.principal.user_id, body.limit_ok, body.expected_day)
        return orders.of_company(conn, c.id)


@router.post("/company-orders/{order_id}/send")
def send(order_id: int, body: SendIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return {"challan_no": orders.send(conn, c.id, order_id, body.day, today(at), at, c.principal.user_id)}
