"""F4 territories and daily beats."""

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from smartsales_api.deps import SessionDep, require
from smartsales_api.schemas.beats import BeatOut, CompareMetric, DeferredVisit, TerritoryOut
from smartsales_api.schemas.common import PROBLEMS, Page
from smartsales_api.schemas.platform import JobAccepted
from smartsales_api.security.scope import Principal
from smartsales_api.services import beats, jobs

router = APIRouter(tags=["beats"], responses=PROBLEMS)
Viewer = Annotated[Principal, Depends(require("territory.view"))]
Optimizer = Annotated[Principal, Depends(require("beat.optimize"))]


@router.post("/beats/optimize", status_code=status.HTTP_202_ACCEPTED)
async def optimize(who: Optimizer, session: SessionDep) -> JobAccepted:
    job = await jobs.enqueue(session, who, "optimize_routes", {})
    return JobAccepted(job_id=job.id)


@router.get("/territories")
async def list_territories(
    who: Viewer,
    session: SessionDep,
    district: str | None = None,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=200, alias="pageSize"),
) -> Page[TerritoryOut]:
    items, total = await beats.territories(session, who, district, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/beats")
async def list_beats(
    who: Viewer,
    session: SessionDep,
    territory: UUID | None = None,
    salesman: UUID | None = None,
    day: Annotated[date | None, Query(alias="date")] = None,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(20, ge=1, le=100, alias="pageSize"),
) -> Page[BeatOut]:
    items, total = await beats.beats(session, who, territory, salesman, day, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/beats/metrics")
async def beat_metrics(
    who: Annotated[Principal, Depends(require("beat.optimize"))], session: SessionDep
) -> list[CompareMetric]:
    """Today's documented routine against the plan, for the whole demo area."""
    return beats.metrics(who.tenant_id, await beats.first_week(session, who.tenant_id))


@router.get("/beats/deferred")
async def deferred(
    who: Viewer,
    session: SessionDep,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=500, alias="pageSize"),
) -> Page[DeferredVisit]:
    items, total = await beats.deferred(session, who, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)
