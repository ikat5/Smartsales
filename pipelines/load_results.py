"""Load pipeline results for the API: forecasts, backtests, model registry, a draft target
plan, and the tenant's result files (data/results/<tenant id>).

Run: make load   (after the pipelines; safe to repeat)
"""

import asyncio
import json
import logging
import shutil
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import delete, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smartsales.targets import draft
from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.services import parameters
from smartsales_api.settings import get_settings

ROOT = Path(__file__).resolve().parents[1]
DRAFT_NAME = "Shop targets, first draft"
METRICS = ("wape", "mase", "bias", "pinball", "coverage")
RESULT_FILES = {
    "network": ["decision_table", "tornado", "frontier", "zones", "lanes"],
    "beats": ["metrics", "deferred", "benchmark", "plan_days", "today_days"],
    "trucks": ["kpis", "lane_forecast", "legs"],
    "targets": ["target_shap", "shop_potential"],
}
log = logging.getLogger("smartsales.load")


def latest(kind: str) -> Path:
    return max((ROOT / "models" / kind).glob("*/manifest.json")).parent


async def load_forecasts(session: AsyncSession, tenant_id: Any) -> str:
    folder = latest("forecast")
    version = folder.name
    table = pd.read_parquet(folder / "forecasts.parquet")
    products = dict(
        (await session.execute(
            select(m.Product.sku_no, m.Product.id).where(m.Product.tenant_id == tenant_id)
        )).all()
    )  # fmt: skip
    districts = dict((await session.execute(select(m.District.name, m.District.id))).all())
    await session.execute(delete(m.Forecast).where(m.Forecast.tenant_id == tenant_id))
    rows = [
        {"tenant_id": tenant_id, "product_id": products[int(r.sku_id)],
         "district_id": districts[r.district], "month": pd.Timestamp(r.month).date(),
         "horizon": int(r.horizon), "scenario": r.scenario, "p10": float(r.p10),
         "p50": float(r.p50), "p90": float(r.p90), "unit": r.unit,
         "number_type": r.number_type, "model_version": version, "source_label": r.source_label}
        for r in table.itertuples()
    ]  # fmt: skip
    for start in range(0, len(rows), 5000):
        await session.execute(insert(m.Forecast), rows[start : start + 5000])
    board = pd.read_csv(folder / "leaderboard.csv")
    await session.execute(
        delete(m.ForecastBacktest).where(m.ForecastBacktest.tenant_id == tenant_id)
    )
    await session.execute(
        insert(m.ForecastBacktest),
        [
            {"tenant_id": tenant_id, "model": r["model"], "metric": metric,
             "value": float(r[metric]), "dataset": r["dataset"], "horizon": int(r["horizon"]),
             "label": r["label"]}
            for r in board.to_dict("records") for metric in METRICS if pd.notna(r[metric])
        ],
    )  # fmt: skip
    log.info("forecasts %s: %d rows", version, len(rows))
    return version


async def register(session: AsyncSession) -> None:
    """The newest manifest of each model kind becomes the active registry entry."""
    for kind in ("forecast", "targets"):
        folder = latest(kind)
        manifest = json.loads((folder / "manifest.json").read_text())
        name = str(manifest.get("name", kind))
        await session.execute(
            update(m.ModelRegistry).where(m.ModelRegistry.name == name).values(is_active=False)
        )
        await session.execute(
            delete(m.ModelRegistry).where(
                m.ModelRegistry.name == name, m.ModelRegistry.version == folder.name
            )
        )
        licences = manifest.get("licences") or manifest.get("licence") or {}
        await session.execute(
            insert(m.ModelRegistry).values(
                name=name, version=folder.name, path=str(folder.relative_to(ROOT)),
                metrics=json.loads(json.dumps(manifest.get("metrics", {}), default=str)),
                licence=json.dumps(licences) if not isinstance(licences, str) else licences,
                git_commit=str(manifest.get("git_commit", "")),
                data_version=str(manifest.get("data_version", "")), is_active=True,
            )
        )  # fmt: skip


async def draft_plan(session: AsyncSession, tenant_id: Any) -> Any:
    """The tenant's first draft plan, created once; its targets are rewritten each run."""
    targets = pd.read_parquet(ROOT / "data" / "targets" / "targets.parquet")
    month = pd.Timestamp(targets["month"].iat[0]).date()
    plan_id = await session.scalar(
        select(m.PlanVersion.id).where(
            m.PlanVersion.tenant_id == tenant_id, m.PlanVersion.name == DRAFT_NAME
        )
    )
    if plan_id is None:
        planner = await session.scalar(
            select(m.User.id).where(
                m.User.tenant_id == tenant_id,
                m.User.roles.any("planner"),  # type: ignore[arg-type]
            )
        )
        plan_id = await session.scalar(
            insert(m.PlanVersion)
            .values(tenant_id=tenant_id, name=DRAFT_NAME, period=month, created_by=planner)
            .returning(m.PlanVersion.id)
        )
    assert plan_id is not None
    shops = draft.demo_shops(ROOT, pd.Series(dtype=float))
    who = draft.salesman_of(ROOT, shops)
    targets["salesman"] = targets["shop_code"].map(who).fillna(targets["salesman"])
    draft.write_plan(ROOT, plan_id, targets)
    return plan_id


def copy_results(tenant_id: Any) -> int:
    count = 0
    for kind, names in RESULT_FILES.items():
        target = ROOT / "data" / "results" / str(tenant_id) / kind
        target.mkdir(parents=True, exist_ok=True)
        for name in names:
            for suffix in (".parquet", ".csv"):
                source = ROOT / "data" / kind / f"{name}{suffix}"
                if source.exists():
                    shutil.copy2(source, target / source.name)
                    count += 1
    return count


async def run() -> None:
    engine = make_engine(get_settings().database_url_direct.get_secret_value())
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as session:
        tenant_id = await parameters.demo_tenant(session)
        await load_forecasts(session, tenant_id)
        await register(session)
        plan_id = await draft_plan(session, tenant_id)
    await engine.dispose()
    log.info("plan %s; %d result files copied", plan_id, copy_results(tenant_id))


def main() -> None:
    logging.basicConfig(format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.setLevel(logging.INFO)
    asyncio.run(run())


if __name__ == "__main__":
    main()
