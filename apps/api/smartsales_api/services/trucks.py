"""F5 truck use and backhaul: B9 result files and the plan's trips in the database."""

from datetime import date
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.schemas.beats import CompareMetric
from smartsales_api.schemas.trucks import LegOut, LoadPlanOut, TripOut
from smartsales_api.schemas.values import label_of, measured, month
from smartsales_api.services import results

DISTANCE = "ESTIMATE: straight line x circuity factor"


def _need(table: Any) -> Any:
    if table is None:
        raise HTTPException(404, "The truck plan has not been run yet.")
    return table


async def plan_month(session: AsyncSession, tenant_id: UUID) -> date:
    found = await session.scalar(select(func.min(m.Trip.week)).where(m.Trip.tenant_id == tenant_id))
    return found or date.today()


def kpis(tenant_id: UUID, when: date) -> list[CompareMetric]:
    table = _need(results.frame(tenant_id, "trucks", "kpis"))
    period = month(when)

    def one(r: dict[str, Any], column: str) -> Any:
        return measured(r[column], r["unit"], "metric", period, label_of(r["source_label"]),
                        f"trucks:{column}")  # fmt: skip

    return [
        CompareMetric(metric=r["metric"], today=one(r, "baseline"), plan=one(r, "plan"))
        for r in table.to_dict("records")
    ]


def trips(tenant_id: UUID, scenario: str) -> list[TripOut]:
    table = _need(results.frame(tenant_id, "trucks", "legs"))
    table = table[table["scenario"] == scenario]
    out = []
    for (trip, truck, day, hired), legs in table.groupby(["trip", "truck", "day", "hired"]):
        out.append(
            TripOut(
                scenario=scenario, trip=int(trip), truck=str(truck), weekday=int(day),
                hired=bool(hired), label=label_of(str(legs["source_label"].iat[0])),
                distance_method=DISTANCE,
                legs=[LegOut(position=int(r["position"]), kind=r["kind"], origin=r["origin"],
                             destination=r["destination"], km=r["km"], kg=r["kg"], m3=r["m3"])
                      for r in legs.sort_values("position").to_dict("records")],
            )
        )  # fmt: skip
    return out


async def load_plans(
    session: AsyncSession, tenant_id: UUID, number: int, size: int
) -> tuple[list[LoadPlanOut], int]:
    stmt = (
        select(m.LoadPlan, m.Trip)
        .join(m.Trip, m.Trip.id == m.LoadPlan.trip_id)
        .where(m.LoadPlan.tenant_id == tenant_id)
    )
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = await session.execute(
        stmt.order_by(m.Trip.week, m.Trip.id).offset((number - 1) * size).limit(size)
    )
    items = [
        LoadPlanOut(
            trip_id=t.id,
            truck_type=t.truck_type,
            week=t.week,
            cost=measured(
                t.cost_bdt,
                "BDT",
                "metric",
                month(t.week),
                t.source_label,
                "trucks (cost parameters are ASSUMPTION)",
            ),
            weight_kg=p.weight_kg,
            volume_m3=p.volume_m3,
            weight_fill_pct=p.weight_fill_pct,
            volume_fill_pct=p.volume_fill_pct,
            stops=list(p.contents.get("stops", [])),
            pickups=list(p.contents.get("pickups", [])),
            cartons_by_sku={k: float(v) for k, v in p.contents.get("cartons_by_sku", {}).items()},
        )  # fmt: skip
        for p, t in rows.all()
    ]
    return items, total


def lane_forecast(tenant_id: UUID) -> Path:
    path = results.tenant_file(tenant_id, "trucks", "lane_forecast.csv")
    if not path.exists():
        raise HTTPException(404, "The truck plan has not been run yet.")
    return path
