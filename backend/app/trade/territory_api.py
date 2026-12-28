"""Dealer areas and holidays. Mounted under /trade. The company writes; a dealer and a salesman read what counts for them."""
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, company, company_for, writable_company
from app.trade import holidays, territory
from app.trade.day_plan_api import DEALER, WRITER as OWN

router = APIRouter(tags=["trade"])
READER, WRITER = Depends(company), Depends(writable_company)
Corner = tuple[Annotated[float, Field(ge=-180, le=180)], Annotated[float, Field(ge=-90, le=90)]]


class ItemIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    kind: Literal[territory.KINDS]
    dealer_id: int | None = None  # empty: nobody serves it
    market_id: int | None = None
    unit_id: str | None = Field(None, max_length=32)
    boundary: list[Corner] | None = Field(None, max_length=500)
    name: str | None = Field(None, max_length=200)


class PublishIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    from_day: date
    items: list[ItemIn] = Field(min_length=1, max_length=2000)
    origin: Literal["suggested", "manual"] = "manual"
    reason: str | None = Field(None, max_length=500)


class PlaceIn(BaseModel):
    lon: float | None = Field(None, ge=-180, le=180)
    lat: float | None = Field(None, ge=-90, le=90)
    active: bool = True

    @model_validator(mode="after")
    def _both(self):
        if (self.lon is None) != (self.lat is None):
            raise ValueError("Give both numbers of the place.")
        return self


class EndIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=500)


def _due(conn, c: CompanyCtx, at: datetime) -> None:
    if not c.is_demo:
        territory.apply_due(conn, c.id, today(at), at)


@router.get("/territories")
def territories(c: CompanyCtx = READER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        _due(conn, c, at)
        return territory.overview(conn, c.id)


@router.get("/territories/suggestion")
def suggestion(c: CompanyCtx = READER):
    with get_engine().connect() as conn:
        return territory.suggestion(conn, c.id)


@router.post("/territories/publish")
def publish(body: PublishIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        territory.publish(conn, c.id, [x.model_dump() for x in body.items], body.from_day, body.origin, body.reason or None, today(at), at, c.principal.user_id, "real")
        return territory.overview(conn, c.id)


@router.post("/territories/{row_id}/end")
def end(row_id: int, body: EndIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        territory.end(conn, c.id, row_id, body.reason, today(at), at, c.principal.user_id)
        return territory.overview(conn, c.id)


@router.put("/dealers/{dealer_id}/place")
def register_place(dealer_id: int, body: PlaceIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        territory.register(conn, c.id, dealer_id, body.lon, body.lat, body.active, at, c.principal.user_id)
    return body


class OfficeIn(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


@router.put("/dealer/office")
def set_office(body: OfficeIn, c: CompanyCtx = OWN, at: datetime = Depends(now)):
    """The dealer's own place on the map. Salesmen start their work there."""
    with get_engine().begin() as conn:
        active = conn.execute(text("select active from dealers where id = :d and company_id = :c"), {"d": c.principal.dealer_id, "c": c.id}).scalar()
        territory.register(conn, c.id, c.principal.dealer_id, body.lon, body.lat, bool(active), at, c.principal.user_id)
    return body


@router.get("/dealer/territory")
def my_territory(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    if c.principal.dealer_id is None:
        raise HTTPException(403, "Your login is not linked to a dealer. Ask your company to fix it.")
    with get_engine().begin() as conn:
        _due(conn, c, at)
        return territory.of_dealer(conn, c.id, c.principal.dealer_id)


# ---------- holidays ----------
@router.get("/holidays")
def list_holidays(c: CompanyCtx = READER, day: date = Depends(today)):
    with get_engine().connect() as conn:
        return holidays.listing(conn, c.id, day)


@router.get("/holidays/mine")
def my_holidays(c: CompanyCtx = Depends(company_for("dealer", "sr")), day: date = Depends(today)):
    with get_engine().connect() as conn:
        did = c.principal.dealer_id or conn.execute(text("select dealer_id from salesmen where id = :s"), {"s": c.principal.salesman_id}).scalar()
        names = dict(conn.execute(text("select id, name from markets where company_id = :c and dealer_id = :d"), {"c": c.id, "d": did}).all())
        return [h | {"markets": h["markets"] and [names[m] for m in h["markets"]]} for h in holidays.Calendar(conn, c.id, did).coming(day)]


@router.post("/holidays", status_code=201)
def add_holiday(body: holidays.HolidayIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        holidays.add(conn, c.id, body, today(at), at, c.principal.user_id, "real")
        return holidays.listing(conn, c.id, today(at))


@router.put("/holidays/{holiday_id}")
def change_holiday(holiday_id: int, body: holidays.HolidayIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        holidays.change(conn, c.id, holiday_id, body, today(at), at, c.principal.user_id, "real")
        return holidays.listing(conn, c.id, today(at))


@router.delete("/holidays/{holiday_id}")
def remove_holiday(holiday_id: int, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        holidays.remove(conn, c.id, holiday_id, today(at), at, c.principal.user_id)
        return holidays.listing(conn, c.id, today(at))
