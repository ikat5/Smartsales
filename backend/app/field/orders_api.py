"""SR order taking endpoints (C3). Mounted under /field by routers/field.py. Who, when, prices and the dealer are the server's."""
from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.clock import now, today
from app.db import get_engine
from app.field import orders
from app.security import CompanyCtx, company_for

router = APIRouter(prefix="/sr", tags=["field"])
SR = Depends(company_for("sr"))
QTY = Field(ge=1, le=100_000)  # pieces


class VisitIn(BaseModel):
    shop_id: int
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


class LineIn(BaseModel):
    product_id: int
    qty: int = QTY
    refused: bool = False


class EndIn(BaseModel):
    lines: list[LineIn] = Field(default_factory=list, max_length=500)  # empty = "no order"
    cancel: bool = False  # the shop cancelled: every line is a failed push


class ReturnIn(BaseModel):
    shop_id: int
    product_id: int
    qty: int = QTY
    reason: str = Field(min_length=1, max_length=40)
    note: str | None = Field(None, max_length=500)


def _tag(c: CompanyCtx) -> str:
    return "simulated" if c.is_demo else "real"


@router.get("/routes")
def sr_routes(c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return orders.day_plan(conn, c.id, c.principal.salesman_id, today(at))


@router.get("/products")
def sr_products(c: CompanyCtx = SR):
    with get_engine().connect() as conn:
        return orders.priced_products(conn, c.id)


@router.post("/visits")
def sr_open_visit(body: VisitIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return orders.open_visit(conn, c.id, c.principal.salesman_id, body.shop_id, body.lon, body.lat, at, today(at), _tag(c))


@router.post("/visits/{visit_id}/end")
def sr_end_visit(visit_id: int, body: EndIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    lines = [orders.Line(x.product_id, x.qty, x.refused) for x in body.lines]
    with get_engine().begin() as conn:
        return orders.end_visit(conn, c.id, c.principal.salesman_id, visit_id, lines, body.cancel, at, today(at), _tag(c))


@router.post("/returns")
def sr_return(body: ReturnIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return orders.add_return(conn, c.id, c.principal.salesman_id, c.principal.user_id, body.shop_id, body.product_id, body.qty,
                                 body.reason, body.note, today(at), _tag(c))
