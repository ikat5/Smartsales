"""FastAPI app. Phase 1: health and data-source attribution. Phase 3: auth, company, products, costs, uploads, jobs.
Phase 4: engines (forecast, hotspots, distribution, targets, routes) and the public benchmark."""
import os
import threading
from contextlib import asynccontextmanager

import anyio.to_thread
import yaml
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app import jobs, push
from app.config import CONFIG_DIR
from app.db import get_engine
from app import news
from app.routers import (admin, alerts, auth, company, costs, data, engines, factory, field, geo, pictures, products, reports, shops, trade, uploads)


@asynccontextmanager
async def lifespan(_):
    # small host: at most API_THREADS requests at once, as each one can load a few hundred MB of result tables
    if os.environ.get("API_THREADS"):
        anyio.to_thread.current_default_thread_limiter().total_tokens = int(os.environ["API_THREADS"])
    yield


app = FastAPI(title="Sylhet SmartSales API", version="0.4.0", lifespan=lifespan)
app.middleware("http")(push.after_change)


@app.exception_handler(Exception)
def crashed(_: Request, __: Exception) -> JSONResponse:
    """In JSON, so the pages can tell a fault in here from a server that is still waking up (then the website answers, in plain text)."""
    return JSONResponse({"detail": "Something went wrong on the server. Try again; if it stays, tell the company."}, 500)


for r in (auth.router, company.router, products.router, costs.router, costs.admin, uploads.router, engines.router,
          engines.bench, geo.router, admin.router, factory.router, trade.router, field.router, reports.router,
          alerts.router, shops.router, news.router, pictures.router, data.router, data.admin):
    app.include_router(r)

if os.environ.get("API_JOB_KINDS"):  # small host: this process also runs these jobs (see app.jobs)
    threading.Thread(target=jobs.work, args=(os.environ["API_JOB_KINDS"].split(","),), daemon=True).start()


@app.get("/health")
async def health():  # async: answers even while API_THREADS=1 is busy with a long request
    with get_engine().connect() as c:
        ext = [r[0] for r in c.execute(text("select extname from pg_extension order by 1"))]
    return {"status": "ok", "extensions": ext}


@app.get("/about-data")
def about_data():
    """Dataset attributions and licences (rule 8), plus the simulator assumptions in plain English."""
    out = yaml.safe_load((CONFIG_DIR / "data_sources.yaml").read_text(encoding="utf-8"))
    md = CONFIG_DIR.parent / "SIMULATOR_ASSUMPTIONS.md"
    out["simulator_assumptions_md"] = md.read_text(encoding="utf-8") if md.exists() else None
    return out
