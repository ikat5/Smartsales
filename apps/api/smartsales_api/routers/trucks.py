"""F5 truck use and backhaul."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import FileResponse

from smartsales_api.deps import SessionDep, require
from smartsales_api.schemas.beats import CompareMetric
from smartsales_api.schemas.common import PROBLEMS, Page
from smartsales_api.schemas.platform import JobAccepted
from smartsales_api.schemas.trucks import LoadPlanOut, TripOut
from smartsales_api.security.scope import Principal
from smartsales_api.services import jobs, trucks

router = APIRouter(prefix="/trucks", tags=["trucks"], responses=PROBLEMS)
Viewer = Annotated[Principal, Depends(require("data.view"))]
Runner = Annotated[Principal, Depends(require("production.edit"))]


@router.post("/plan", status_code=status.HTTP_202_ACCEPTED)
async def plan_trucks(who: Runner, session: SessionDep) -> JobAccepted:
    job = await jobs.enqueue(session, who, "trucks", {})
    return JobAccepted(job_id=job.id)


@router.get("/kpis")
async def truck_kpis(who: Viewer, session: SessionDep) -> list[CompareMetric]:
    """Baseline ("today") against the plan, per month."""
    return trucks.kpis(who.tenant_id, await trucks.plan_month(session, who.tenant_id))


@router.get("/lanes")
async def truck_lanes(
    who: Viewer, scenario: str = Query("plan", pattern="^(baseline|plan)$")
) -> list[TripOut]:
    """One demo week of trips, each with its legs."""
    return trucks.trips(who.tenant_id, scenario)


@router.get("/load-plans")
async def load_plans(
    who: Viewer,
    session: SessionDep,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=200, alias="pageSize"),
) -> Page[LoadPlanOut]:
    items, total = await trucks.load_plans(session, who.tenant_id, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get(
    "/lane-forecast",
    response_class=FileResponse,
    responses={200: {"content": {"text/csv": {}}}},
)
async def lane_forecast(who: Viewer) -> FileResponse:
    """Weekly tonnes and m3 per lane for carriers (SYNTHETIC demand)."""
    return FileResponse(
        trucks.lane_forecast(who.tenant_id), media_type="text/csv",
        filename="lane_forecast.csv",
    )  # fmt: skip
