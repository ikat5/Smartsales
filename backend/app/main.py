"""FastAPI app. Phase 1: health and data-source attribution. Phase 3: auth, company, products, costs, uploads, jobs.
Phase 4: engines (forecast, hotspots, distribution, targets, routes) and the public benchmark."""
import yaml
from fastapi import FastAPI
from sqlalchemy import text

from app.config import CONFIG_DIR
from app.db import get_engine
from app.routers import admin, auth, company, costs, engines, geo, products, uploads

app = FastAPI(title="Sylhet SmartSales API", version="0.4.0")
for r in (auth.router, company.router, products.router, costs.router, costs.admin, uploads.router, engines.router,
          engines.bench, geo.router, admin.router):
    app.include_router(r)


@app.get("/health")
def health():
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
