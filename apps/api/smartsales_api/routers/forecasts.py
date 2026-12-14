"""F1 demand forecast."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from smartsales_api.deps import SessionDep, require
from smartsales_api.schemas.common import PROBLEMS, Page
from smartsales_api.schemas.forecasts import Drivers, ForecastOut, LeaderboardRow, MapValue
from smartsales_api.schemas.platform import JobAccepted
from smartsales_api.schemas.values import Range, measured, month
from smartsales_api.security.scope import Principal
from smartsales_api.services import forecasts, jobs

router = APIRouter(prefix="/forecasts", tags=["forecasts"], responses=PROBLEMS)
Viewer = Annotated[Principal, Depends(require("forecast.view"))]
Runner = Annotated[Principal, Depends(require("production.edit"))]
Scenario = Query("normal", pattern="^(cold|normal|mild)$")


@router.post("/run", status_code=status.HTTP_202_ACCEPTED)
async def run_forecast(who: Runner, session: SessionDep) -> JobAccepted:
    job = await jobs.enqueue(session, who, "forecast", {})
    return JobAccepted(job_id=job.id)


@router.get("")
async def list_forecasts(
    who: Viewer,
    session: SessionDep,
    product: int | None = Query(None, ge=1, le=100_000, description="SKU number"),
    district: str | None = None,
    scenario: str | None = Query(None, pattern="^(cold|normal|mild)$"),
    month_: Annotated[date | None, Query(alias="month")] = None,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=500, alias="pageSize"),
) -> Page[ForecastOut]:
    filters = {"product": product, "district": district, "scenario": scenario, "month": month_}
    items, total = await forecasts.page(session, who, filters, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/leaderboard")
async def get_leaderboard(
    who: Viewer, session: SessionDep, dataset: str | None = None
) -> list[LeaderboardRow]:
    folder = await forecasts.model_folder(session)
    if folder is None:
        raise HTTPException(404, "No forecast model is loaded yet.")
    return forecasts.leaderboard(folder, dataset)


@router.get("/drivers")
async def get_drivers(
    who: Viewer,
    session: SessionDep,
    product: Annotated[int, Query(ge=1, le=100_000)],
    district: str,
    month_: Annotated[date, Query(alias="month")],
    scenario: str = Scenario,
) -> Drivers:
    folder = await forecasts.model_folder(session)
    found = forecasts.drivers(folder, product, district, month_, scenario) if folder else None
    if found is None:
        raise HTTPException(404, "No forecast for that product, district and month.")
    return found


@router.get("/map")
async def get_map(
    who: Viewer,
    session: SessionDep,
    product: Annotated[int, Query(ge=1, le=100_000)],
    month_: Annotated[date, Query(alias="month")],
    scenario: str = Scenario,
) -> list[MapValue]:
    rows = await forecasts.by_district(session, who, product, month_, scenario)
    return [
        MapValue(
            district=d.name,
            district_id=d.id,
            value=measured(
                f.p50,
                f.unit,
                "forecast_demand",
                month(f.month),
                f.source_label,
                f.model_version,
                Range(p10=f.p10, p50=f.p50, p90=f.p90),
            ),
        )  # fmt: skip
        for f, _, d in rows
    ]
