"""The salesman finishes the day and says why shops were missed. Mounted under /field/sr."""
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.field.orders_api import _tag, happened
from app.field.sr_day import sr_with_plan
from app.security import CompanyCtx, company_for
from app.trade import missed_store as store

router = APIRouter(prefix="/sr", tags=["field"])


class ReasonIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    shop_id: int
    reason: Literal["no_time", "road", "rain", "vehicle", "market_closed", "other"]
    note: str | None = Field(None, max_length=300)


class DayEndIn(BaseModel):
    reasons: list[ReasonIn] = Field(default_factory=list, max_length=500)


def summary(conn, c: CompanyCtx, day) -> dict:
    sid, (lo, hi) = c.principal.salesman_id, store.bounds(day)
    stops = store.stops_of(conn, c.id, sid, day)
    missed = [s for s in stops if store.is_missed(s)]
    p = {"c": c.id, "s": sid, "lo": lo, "hi": hi, "day": day}
    end = conn.execute(text("select ended_at, ended_by from sr_day_ends where salesman_id = :s and day = :day"), p).mappings().first()
    sold = conn.execute(text("""select coalesce(sum(l.qty * l.unit_price), 0) from orders o join order_lines l on l.order_id = o.id
        where o.company_id = :c and o.salesman_id = :s and o.order_day = :day and o.status <> 'cancelled'"""), p).scalar()
    got = conn.execute(text("""select coalesce(sum(paid), 0) from shop_ledger where company_id = :c and salesman_id = :s and at >= :lo and at < :hi"""), p).scalar()
    got += conn.execute(text("select coalesce(sum(amount_collected), 0) from delivery_trips where company_id = :c and salesman_id = :s and at >= :lo and at < :hi"), p).scalar()
    return {"day": day, "planned": len(stops), "visited": len(stops) - len(missed), "ended": end and dict(end), "sold": float(sold), "collected": float(got),
            "missed": [{"id": s["shop_id"], "name": s["name"], "days": s["missed_days"], "reason": s["miss_reason"]} for s in missed]}


@router.get("/day-end")
def day_end(c: CompanyCtx = Depends(sr_with_plan), at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return summary(conn, c, today(at))


@router.post("/day-end")
def finish_day(body: DayEndIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(happened)):
    """Every missed shop needs one reason. The shops go to the next route by themselves; the salesman cannot take them off."""
    day, sid, why = today(at), c.principal.salesman_id, {x.shop_id: (x.reason, x.note or None) for x in body.reasons}
    with get_engine().begin() as conn:
        if conn.execute(text("select 1 from sr_day_ends where salesman_id = :s and day = :d"), {"s": sid, "d": day}).scalar():
            return summary(conn, c, day)  # sent twice, or the server closed it first
        missed = [s for s in store.stops_of(conn, c.id, sid, day) if store.is_missed(s)]
        for s in missed:
            if s["shop_id"] not in why:
                raise HTTPException(422, f"Say why {s['name']} was missed.")
            if why[s["shop_id"]][0] == "other" and not why[s["shop_id"]][1]:
                raise HTTPException(422, f"Write what happened at {s['name']}.")
        store.close_day(conn, c.id, sid, day, at, "salesman", why, _tag(c))
        return summary(conn, c, day)
