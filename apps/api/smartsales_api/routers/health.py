from typing import Annotated

from fastapi import APIRouter, Depends, Response

from smartsales_api.deps import database_ok, models_loaded
from smartsales_api.schemas.health import Health, Readiness, ReadyChecks

router = APIRouter(tags=["health"])


@router.get("/healthz")
def healthz() -> Health:
    return Health()


@router.get("/readyz", responses={503: {"model": Readiness}})
def readyz(
    response: Response,
    database: Annotated[bool, Depends(database_ok)],
    models: Annotated[bool, Depends(models_loaded)],
) -> Readiness:
    ready = database and models
    if not ready:
        response.status_code = 503
    return Readiness(
        status="ready" if ready else "not_ready",
        checks=ReadyChecks(database=database, models=models),
    )
