"""F3 distribution model comparison: A Direct, B Three-tier, C Hybrid."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from smartsales_api.deps import SessionDep, require
from smartsales_api.schemas.common import PROBLEMS
from smartsales_api.schemas.network import (
    FrontierPoint,
    Kpi,
    MonteCarloRow,
    ScenarioOut,
    TopsisRequest,
    TopsisResult,
    TornadoRow,
    ZoneRow,
)
from smartsales_api.schemas.platform import JobAccepted
from smartsales_api.security.scope import Principal
from smartsales_api.services import jobs, network

router = APIRouter(prefix="/network", tags=["network"], responses=PROBLEMS)
Viewer = Annotated[Principal, Depends(require("data.view"))]
Runner = Annotated[Principal, Depends(require("production.edit"))]
Kind = Query(None, pattern="^[ABC]$")


@router.post("/scenarios/run", status_code=status.HTTP_202_ACCEPTED)
async def run_scenarios(who: Runner, session: SessionDep) -> JobAccepted:
    job = await jobs.enqueue(session, who, "network", {})
    return JobAccepted(job_id=job.id)


@router.get("/scenarios")
async def list_scenarios(who: Viewer, session: SessionDep) -> list[ScenarioOut]:
    return await network.scenarios(session, who.tenant_id)


@router.get("/scenarios/{scenario_id}/flows")
async def scenario_flows(scenario_id: UUID, who: Viewer, session: SessionDep) -> dict[str, Any]:
    """GeoJSON lines from factory to hub to distributor, with monthly cartons."""
    return await network.flows(session, who.tenant_id, scenario_id)


@router.get("/waterfall")
async def waterfall(
    who: Viewer, session: SessionDep, kind: str = Query("A", pattern="^[ABC]$")
) -> list[Kpi]:
    return network.waterfall(await network.scenarios(session, who.tenant_id), kind)


@router.get("/tornado")
async def tornado(who: Viewer, kind: str | None = Kind) -> list[TornadoRow]:
    return network.tornado(who.tenant_id, kind)


@router.get("/montecarlo")
async def montecarlo(who: Viewer, session: SessionDep) -> list[MonteCarloRow]:
    return await network.montecarlo(session, who.tenant_id)


@router.get("/frontier")
async def frontier(who: Viewer) -> list[FrontierPoint]:
    return network.frontier(who.tenant_id)


@router.get("/zones")
async def zones(who: Viewer) -> list[ZoneRow]:
    return network.zones(who.tenant_id)


@router.post("/topsis")
async def topsis(body: TopsisRequest, who: Viewer) -> TopsisResult:
    return network.topsis(who.tenant_id, body.weights)
