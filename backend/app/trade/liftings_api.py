"""Lifting endpoints (B2). Mounted under /trade by routers/trade.py. Management only; prices come from the product list."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.db import get_engine
from app.security import CompanyCtx, company, writable_company
from app.trade import dealers, liftings, receipts, stock

router = APIRouter(prefix="/liftings", tags=["trade"])


class LineIn(BaseModel):
    product_id: int
    cartons: float = Field(gt=0, le=1_000_000)
    amount: float | None = Field(None, ge=0, le=1_000_000_000)  # blank = cartons x pieces per carton x trade price


class LiftingIn(BaseModel):
    dealer_id: int
    day: date
    lines: list[LineIn] = Field(max_length=2000)


def _form(conn, cid, dealer_id: int, day: date) -> dict:
    d = dealers.one_dealer(conn, cid, dealer_id)
    if d is None:
        raise HTTPException(404, "Dealer not found.")
    lines = liftings.day_lines(conn, cid, dealer_id, day)
    return {"dealer": {"id": d["id"], "code": d["code"], "name": d["name"]}, "day": day, "lines": lines,
            "total": sum(float(r["amount"] or 0) for r in lines)}


@router.get("")
def get_lifting(dealer_id: int, day: date, c: CompanyCtx = Depends(company)):
    """The product list with the cartons (and amount) this dealer lifted on the day."""
    with get_engine().connect() as conn:
        return _form(conn, c.id, dealer_id, day)


@router.put("")
def save_lifting(body: LiftingIn, c: CompanyCtx = Depends(writable_company)):
    """Replace the dealer's lifting of the day. A line without an amount is priced by the server."""
    if len({ln.product_id for ln in body.lines}) < len(body.lines):
        raise HTTPException(422, "A product is listed twice.")
    with get_engine().begin() as conn:
        _form(conn, c.id, body.dealer_id, body.day)  # 404 for a dealer of another company
        stock.lock(conn, body.dealer_id)  # the dealer may be receiving this day right now
        if receipts.received(conn, c.id, [body.day], body.dealer_id):
            raise HTTPException(409, "The dealer already counted the goods of this day, so it cannot change. Enter a correction on another day.")
        try:
            liftings.save_day(conn, c.id, body.dealer_id, body.day, [ln.model_dump() for ln in body.lines])
        except ValueError as e:
            raise HTTPException(422, str(e))
        return _form(conn, c.id, body.dealer_id, body.day)
