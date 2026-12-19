"""Alert list, unread count and "seen" for management."""
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, model_validator

from app import alerts
from app.clock import now
from app.db import get_engine
from app.security import CompanyCtx, company, writable_company

router = APIRouter(prefix="/alerts", tags=["alerts"])
Kind = Literal[tuple(alerts.KINDS)]


def management(c: CompanyCtx = Depends(company)) -> CompanyCtx:
    """Only the company's own management: not production, dealer or SR, and not the platform admin (NFR-02).

    shortcut: until ticket F2 is merged; `company` itself then refuses every other role, so use that instead."""
    if c.principal.role != "company_user":
        raise HTTPException(403, "Only company management can see this.")
    return c


@router.get("")
def list_(day: date | None = None, kind: Kind | None = None, salesman_id: int | None = None,
          market_id: int | None = None, limit: int = Query(50, ge=1, le=500), c: CompanyCtx = Depends(management)):
    with get_engine().connect() as conn:
        return {"unread": alerts.unread_count(conn, c.id),
                "items": alerts.list_alerts(conn, c.id, day=day, kind=kind, salesman_id=salesman_id,
                                            market_id=market_id, limit=limit)}


class SeenIn(BaseModel):
    ids: list[int] | None = Field(None, min_length=1, max_length=500)
    up_to_id: int | None = Field(None, ge=1)  # "mark all read": alerts that arrived after the list stay unread

    @model_validator(mode="after")
    def _one(self):
        if (self.ids is None) == (self.up_to_id is None):
            raise ValueError("send either ids or up_to_id")
        return self


@router.post("/seen")
def seen(body: SeenIn, c: CompanyCtx = Depends(management), _: CompanyCtx = Depends(writable_company),
         at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        marked = alerts.mark_seen(conn, c.id, at, ids=body.ids, up_to_id=body.up_to_id)
        return {"marked": marked, "unread": alerts.unread_count(conn, c.id)}
