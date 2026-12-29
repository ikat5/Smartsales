"""Morning goods, the dealer's balanced books, and suggestions. Mounted under /trade."""
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx
from app.trade import books, handover, tips
from app.trade.ops_api import DEALER, WRITER

router = APIRouter(prefix="/dealer", tags=["trade"])


@router.get("/morning")
def morning_goods(day: date | None = None, c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """Today, or what happened on an earlier day."""
    if day and day > today(at):
        raise HTTPException(422, "Pick today or an earlier day.")
    with get_engine().connect() as conn:
        return handover.morning(conn, c.id, c.principal.dealer_id, day or today(at), past=day is not None and day < today(at))


@router.post("/morning")
def give_goods(body: handover.GiveIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        handover.give(conn, c.id, c.principal.dealer_id, body, today(at), at, c.principal.user_id, "real")
        return handover.morning(conn, c.id, c.principal.dealer_id, today(at))


@router.post("/morning/{handover_id}/accept")
def accept_count(handover_id: int, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """The salesman counted something else, and the dealer agrees."""
    with get_engine().begin() as conn:
        handover.settle(conn, c.id, c.principal.dealer_id, handover_id, at, c.principal.user_id)
        return handover.morning(conn, c.id, c.principal.dealer_id, today(at))


@router.get("/books")
def dealer_books(c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return books.of_dealer(conn, c.id, c.principal.dealer_id)


@router.get("/tips")
def dealer_tips(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        did, day = c.principal.dealer_id, today(at)
        return {"late": tips.pay_late(conn, c.id, did, day), "out": tips.run_out(conn, c.id, did, day)}
