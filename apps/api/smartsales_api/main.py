from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from sqlalchemy.ext.asyncio import async_sessionmaker

from smartsales_api import errors
from smartsales_api.db.engine import make_engine
from smartsales_api.logs import setup_logging
from smartsales_api.routers import (
    auth,
    beats,
    forecasts,
    health,
    jobs,
    network,
    plans,
    platform,
    trucks,
    views,
)
from smartsales_api.settings import get_settings


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Settings load here, not at import, so `make contract` runs without secrets.
    settings = get_settings()
    setup_logging()
    app.state.engine = make_engine(
        settings.database_url.get_secret_value(), settings.db_statement_cache_size
    )
    app.state.sessions = async_sessionmaker(app.state.engine, expire_on_commit=False)
    yield
    await app.state.engine.dispose()


app = FastAPI(
    title="SmartSales BD API",
    version="0.1.0",
    lifespan=lifespan,
    # Operation ids are the handler names (unique), so generated clients get short names.
    generate_unique_id_function=lambda route: route.name,
)
errors.install(app)


def openapi() -> dict[str, Any]:
    """Error responses are RFC 9457 problem+json; FastAPI documents them as application/json."""
    if app.openapi_schema is None:
        schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
        for operations in schema["paths"].values():
            for operation in operations.values():
                for code, response in operation.get("responses", {}).items():
                    content = response.get("content", {})
                    if code[0] in "45" and "application/json" in content:
                        content["application/problem+json"] = content.pop("application/json")
        app.openapi_schema = schema
    return app.openapi_schema


app.openapi = openapi  # type: ignore[method-assign]
ROUTERS = (health, auth, jobs, platform, forecasts, plans, network, beats, trucks, views)
for module in ROUTERS:
    app.include_router(module.router, prefix="/api/v1")
