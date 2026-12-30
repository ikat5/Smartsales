"""Data management of the company: what was collected behind the orders, how complete it is, and the tables a later forecast can start from.
Only the company's own users come in (`company`); every query is limited to their company. No forecast is made here."""
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.clock import now, today
from app.collect import calendar, explore, promotions, weather, worker
from app.db import get_engine
from app.security import CompanyCtx, Principal, company, require_admin, writable_company
from app.trade.change_log import log_change

router = APIRouter(prefix="/data", tags=["data"])
admin = APIRouter(prefix="/admin/calendar", tags=["admin"])
Str = Annotated[str | None, Query(max_length=160)]


def filters(date_from: date | None = None, date_to: date | None = None, product_id: int | None = None, sku: Str = None, shop_id: int | None = None, dealer_id: int | None = None, salesman_id: int | None = None,
            district: Str = None, upazila: Str = None, union: Str = None, locality: Str = None, shop_type: Str = None, tier: Str = None, status: Str = None, channel: Str = None, order_id: int | None = None,
            issue: Str = None) -> explore.Filters:
    if date_from and date_to and date_to < date_from:
        raise HTTPException(422, "The last day is before the first day.")
    return explore.Filters(date_from, date_to, product_id, sku, shop_id, dealer_id, salesman_id, district, upazila, union, locality, shop_type, tier, status, channel, order_id, issue)


@router.get("/options")
def options(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        return explore.options(conn, c.id)


@router.get("/overview")
def overview(f: explore.Filters = Depends(filters), c: CompanyCtx = Depends(company), day: date = Depends(today)):
    with get_engine().connect() as conn:
        return explore.overview(conn, c.id, f, day)


@router.get("/quality")
def quality(f: explore.Filters = Depends(filters), c: CompanyCtx = Depends(company), day: date = Depends(today)):
    with get_engine().connect() as conn:
        return explore.quality(conn, c.id, f, day)


class RetryIn(BaseModel):
    ids: list[int] | None = Field(None, max_length=1000)  # empty: all that failed


@router.post("/quality/retry")
def retry(b: RetryIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    """Try the failed ones again, and work off what waits, now."""
    with get_engine().begin() as conn:
        n = conn.execute(text("""update data_events set status = 'waiting', tries = 0, next_at = :at where company_id = :c and (status = 'failed' or status = 'waiting' and tries > 0)
            and (cast(:i as bigint[]) is null or id = any(cast(:i as bigint[])))"""), {"at": at, "c": c.id, "i": b.ids}).rowcount
        if n:
            log_change(conn, c.id, at, c.principal.user_id, "data_retry", f"{n} data events")
    return {"again": n, "worked": worker.run_batch(at, c.id)}


@router.get("/table/{name}")
def table(name: Literal[tuple(explore.TABLES)], f: explore.Filters = Depends(filters), q: Annotated[str, Query(max_length=100)] = "", sort: Str = None, desc: bool = True,
          limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0, le=10_000_000)] = 0, format: Literal["json", "csv", "xlsx"] = "json",
          c: CompanyCtx = Depends(company), day: date = Depends(today)):
    with get_engine().connect() as conn:
        return explore.table(conn, c.id, name, f, day, q, sort, desc, limit, offset, format)


@router.get("/products/{product_id}")
def product(product_id: int, f: explore.Filters = Depends(filters), c: CompanyCtx = Depends(company), day: date = Depends(today)):
    with get_engine().connect() as conn:
        return explore.product_detail(conn, c.id, product_id, f, day)


@router.get("/orders/{order_id}")
def order(order_id: int, c: CompanyCtx = Depends(company), day: date = Depends(today)):
    with get_engine().connect() as conn:
        return explore.order_detail(conn, c.id, order_id, day)


@router.get("/promotions")
def list_promotions(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        return promotions.rows(conn, c.id)


@router.post("/promotions", status_code=201)
def add_promotion(b: promotions.PromotionIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return {"id": promotions.add(conn, c.id, b, at, c.principal.user_id, "real")}


@router.delete("/promotions/{promotion_id}", status_code=204)
def remove_promotion(promotion_id: int, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        promotions.remove(conn, c.id, promotion_id, at, c.principal.user_id)


class MoonIn(BaseModel):
    event_key: Literal[calendar.MOON]
    day: date


@admin.get("")
def moon_dates(_: Principal = Depends(require_admin)):
    """Festivals that follow the moon, with the weather collection beside them: both serve all companies."""
    with get_engine().connect() as conn:
        return {"dates": calendar.moon_dates(conn), "weather": weather.last_run(conn)}


@admin.post("")
def confirm_moon_date(b: MoonIn, p: Principal = Depends(require_admin)):
    with get_engine().begin() as conn:
        try:
            calendar.confirm(conn, b.event_key, b.day, "the platform admin")
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        return {"dates": calendar.moon_dates(conn)}
