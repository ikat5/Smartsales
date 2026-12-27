"""The company's own view: prices with a start date, goods sent against goods received, all dealers at a glance, who did what. Mounted under /trade."""
from datetime import date, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, company, writable_company
from app.trade import period, photos, prices, receipts

router = APIRouter(tags=["trade"])
READER, WRITER = Depends(company), Depends(writable_company)


class PriceIn(BaseModel):
    from_day: date
    ptr: Decimal = Field(gt=0, le=1_000_000, decimal_places=2)


class SaleIn(BaseModel):
    on_sale: bool


@router.get("/prices")
def list_prices(c: CompanyCtx = READER, day: date = Depends(today)):
    with get_engine().connect() as conn:
        return prices.listing(conn, c.id, day)


@router.post("/prices/{product_id}")
def new_price(product_id: int, body: PriceIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """The price counts from the day on. Orders that are already written keep their price."""
    with get_engine().begin() as conn:
        prices.schedule(conn, c.id, product_id, body.from_day, body.ptr, today(at), at, c.principal.user_id, "real")
        return prices.listing(conn, c.id, today(at))


@router.delete("/prices/{product_id}/{price_id}")
def withdraw_price(product_id: int, price_id: int, c: CompanyCtx = WRITER, day: date = Depends(today)):
    with get_engine().begin() as conn:
        prices.withdraw(conn, c.id, product_id, price_id, day)
        return prices.listing(conn, c.id, day)


@router.put("/products/{product_id}/sale")
def set_sale(product_id: int, body: SaleIn, c: CompanyCtx = WRITER, day: date = Depends(today)):
    """Stop selling a product, or sell it again. Its history stays."""
    with get_engine().begin() as conn:
        prices.discontinue(conn, c.id, product_id, None if body.on_sale else day)
        return prices.listing(conn, c.id, day)


@router.get("/receipts/photos/{photo_id}")
def receipt_photo(photo_id: int, c: CompanyCtx = READER):
    with get_engine().connect() as conn:
        data, kind = photos.load(conn, c.id, photo_id)
    return Response(data, media_type=kind, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"})


@router.get("/receipts")
def list_receipts(c: CompanyCtx = READER):
    with get_engine().connect() as conn:
        return receipts.for_company(conn, c.id)


@router.get("/overview")
def dealers_overview(c: CompanyCtx = READER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return period.company(conn, c.id, today(at), at)


@router.get("/audit")
def audit_list(c: CompanyCtx = READER):
    with get_engine().connect() as conn:
        return period.audit(conn, c.id)
