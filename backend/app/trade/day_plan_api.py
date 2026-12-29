"""The dealer plans the salesmen's days and keeps the book of unpaid money. Mounted under /trade. The dealer comes from the token."""
from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, company_for
from app.trade import day_plan_store as store
from app.trade import dues, missed_store, territory

router = APIRouter(prefix="/dealer", tags=["trade"])
DEALER = Depends(company_for("dealer"))
Weekdays = Annotated[list[Annotated[int, Field(ge=0, le=6)]], Field(max_length=7)]


def _writer(c: CompanyCtx = DEALER) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only.")
    return c


WRITER = Depends(_writer)


class ListIn(BaseModel):
    salesman_id: int
    market_id: int
    shop_ids: list[int] = Field(max_length=500)


class RemovedIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    shop_id: int
    reason: str = Field(min_length=3, max_length=300)


class PlanIn(BaseModel):
    day: date
    salesmen: list[ListIn] = Field(max_length=500)  # a salesman who is left out has a day off
    removed: list[RemovedIn] = Field(default_factory=list, max_length=500)  # moved shops the dealer takes off the route
    early_reason: Annotated[str, Field(min_length=3, max_length=300)] | None = None  # why a later day is planned before the evening hour


class DaysIn(BaseModel):
    closed_days: Weekdays  # Monday = 0
    haat_days: Weekdays


@router.get("/day-plan")
def day_plan(day: date | None = None, c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """The plan of `day` (tomorrow by default). A later day can be published from `opens_at`, the evening before. The day after `plan_auto_time` of the evening before is saved when it is opened."""
    current = today(at)
    day = day or current + timedelta(days=1)
    with get_engine().begin() as conn:
        if not c.is_demo:
            territory.apply_due(conn, c.id, current, at)
            missed_store.roll(conn, c.id, c.principal.dealer_id, at)
        if not c.is_demo and day >= current:
            store.ensure(conn, c.id, c.principal.dealer_id, day, at)
        return store.view(conn, c.id, c.principal.dealer_id, day, at)


@router.put("/day-plan")
def save_day_plan(body: PlanIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    wanted = {x.salesman_id: (x.market_id, x.shop_ids) for x in body.salesmen}
    if len(wanted) != len(body.salesmen):
        raise HTTPException(422, "Give each salesman one list.")
    with get_engine().begin() as conn:
        store.save(conn, c.id, c.principal.dealer_id, body.day, wanted, at, today(at), c.principal.user_id, "real",
                   {x.shop_id: x.reason for x in body.removed}, body.early_reason)
        return store.view(conn, c.id, c.principal.dealer_id, body.day, at)


class HandOverIn(BaseModel):
    from_salesman: int
    to_salesman: int


@router.post("/day-plan/hand-over")
def hand_over(body: HandOverIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        n = store.hand_over(conn, c.id, c.principal.dealer_id, body.from_salesman, body.to_salesman, today(at))
        return {"moved": n, **store.view(conn, c.id, c.principal.dealer_id, today(at), at)}


@router.put("/markets/{market_id}/days")
def market_days(market_id: int, body: DaysIn, c: CompanyCtx = WRITER):
    with get_engine().begin() as conn:
        store.set_market_days(conn, c.id, c.principal.dealer_id, market_id, body.closed_days, body.haat_days)
    return body


@router.get("/dues")
def list_dues(c: CompanyCtx = DEALER):
    """Shops that owe money: the earliest payment day first, then the largest amount. Unknown = deliveries without a collected amount."""
    with get_engine().connect() as conn:
        rows = dues.balances(conn, c.id, c.principal.dealer_id).values()
    owing = sorted((r for r in rows if r["owed"] > 0), key=lambda r: (r["promised_day"] or date.max, -r["owed"], r["id"]))
    return {"total": round(sum(r["owed"] for r in owing), 2), "unknown": sum(r["unknown"] for r in rows), "shops": owing}


@router.post("/shops/{shop_id}/payment")
def dealer_payment(shop_id: int, body: dues.EntryIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """A payment, an older due from the dealer's own book, or a payment day. Also for a shop that left the routes but still owes."""
    did = c.principal.dealer_id
    with get_engine().begin() as conn:
        mine = conn.execute(text("""select 1 from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id
                                    where rs.company_id = :c and rs.shop_id = :s and k.dealer_id = :d limit 1"""), {"c": c.id, "s": shop_id, "d": did}).scalar()
        if not mine and shop_id not in dues.balances(conn, c.id, did, [shop_id]):
            raise HTTPException(404, "Shop not found.")
        return dues.add_entry(conn, c.id, did, shop_id, body, today(at), at, c.principal.user_id, "dealer", "real")
