"""Forecast reads: the database for numbers, the active model folder for texts and scores."""

from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.schemas.forecasts import Drivers, ForecastOut, LeaderboardRow, ProductRef
from smartsales_api.schemas.values import Range, label_of, measured, month
from smartsales_api.security.scope import Principal
from smartsales_api.services import results
from smartsales_api.settings import ROOT


async def model_folder(session: AsyncSession) -> Path | None:
    path = await session.scalar(
        select(m.ModelRegistry.path).where(
            m.ModelRegistry.name == "forecast", m.ModelRegistry.is_active
        )
    )
    return ROOT / path if path else None


def _query(who: Principal) -> Select[m.Forecast, m.Product, m.District]:
    return (
        select(m.Forecast, m.Product, m.District)
        .join(m.Product, m.Product.id == m.Forecast.product_id)
        .join(m.District, m.District.id == m.Forecast.district_id)
        .where(m.Forecast.tenant_id == who.tenant_id)
    )


def _out(f: m.Forecast, p: m.Product, d: m.District) -> ForecastOut:
    return ForecastOut(
        product=ProductRef(id=p.id, sku_no=p.sku_no, name=p.name), district=d.name,
        district_id=d.id, month=f.month, horizon=f.horizon, scenario=f.scenario,
        model_version=f.model_version,
        demand=measured(f.p50, f.unit, "forecast_demand", month(f.month), f.source_label,
                        f.model_version, Range(p10=f.p10, p50=f.p50, p90=f.p90)),
    )  # fmt: skip


async def page(
    session: AsyncSession,
    who: Principal,
    filters: dict[str, Any],
    number: int,
    size: int,
) -> tuple[list[ForecastOut], int]:
    stmt = _query(who)
    if filters.get("product"):
        stmt = stmt.where(m.Product.sku_no == filters["product"])
    if filters.get("district"):
        stmt = stmt.where(m.District.name == filters["district"])
    if filters.get("scenario"):
        stmt = stmt.where(m.Forecast.scenario == filters["scenario"])
    if filters.get("month"):
        stmt = stmt.where(m.Forecast.month == filters["month"])
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = await session.execute(
        stmt.order_by(m.Product.sku_no, m.District.name, m.Forecast.month, m.Forecast.scenario)
        .offset((number - 1) * size)
        .limit(size)
    )
    return [_out(*row) for row in rows.all()], total


async def by_district(
    session: AsyncSession, who: Principal, product: int, when: Any, scenario: str
) -> list[tuple[m.Forecast, m.Product, m.District]]:
    stmt = _query(who).where(
        m.Product.sku_no == product, m.Forecast.month == when, m.Forecast.scenario == scenario
    )
    rows = await session.execute(stmt.order_by(m.District.name))
    return [(f, p, d) for f, p, d in rows.all()]


def leaderboard(folder: Path, dataset: str | None) -> list[LeaderboardRow]:
    table = pd.read_csv(folder / "leaderboard.csv")
    if dataset:
        table = table[table["dataset"] == dataset]

    def num(value: Any) -> float | None:
        return None if pd.isna(value) else float(value)

    return [
        LeaderboardRow(
            dataset=r["dataset"],
            label=label_of(r["label"]),
            horizon=int(r["horizon"]),
            model=r["model"],
            wape=num(r["wape"]),
            mase=num(r["mase"]),
            bias=num(r["bias"]),
            pinball=num(r["pinball"]),
            coverage=num(r["coverage"]),
            passes_rule=bool(r["passes_rule"]),
            chosen=bool(r["chosen"]),
        )  # fmt: skip
        for r in table.to_dict("records")
    ]


def drivers(folder: Path, product: int, district: str, when: Any, scenario: str) -> Drivers | None:
    table = results.read(folder / "forecasts.parquet")
    if table is None:
        return None
    rows = table[
        (table["sku_id"] == product) & (table["district"] == district)
        & (table["month"] == pd.Timestamp(when)) & (table["scenario"] == scenario)
    ]  # fmt: skip
    if rows.empty:
        return None
    row = rows.iloc[0]
    differs = row["model"] != row["drivers_model"]
    return Drivers(
        product=row["product"], district=district, month=pd.Timestamp(row["month"]).date(),
        scenario=scenario, chosen_model=row["model"], explained_model=row["drivers_model"],
        texts=[str(t) for t in row["drivers"]], label=label_of(row["source_label"]),
        note=(f"The texts explain {row['drivers_model']}; the forecast comes from {row['model']}."
              if differs else None),
    )  # fmt: skip
