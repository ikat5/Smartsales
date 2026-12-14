"""F3 distribution model comparison: the B7 tables in the database and its panel files."""

import json
from typing import Any
from uuid import UUID

import pandas as pd
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales.network import decide
from smartsales_api.db import models as m
from smartsales_api.schemas import network as s
from smartsales_api.schemas.values import label_of, measured, month
from smartsales_api.services import results

COMPONENTS = ("primary_freight", "secondary_freight", "hub_handling", "hub_fixed",
              "middle_margin", "end_margin", "holding", "expiry", "credit")  # fmt: skip


async def scenarios(session: AsyncSession, tenant_id: UUID) -> list[s.ScenarioOut]:
    rows = list(
        await session.scalars(
            select(m.NetworkScenario)
            .where(m.NetworkScenario.tenant_id == tenant_id)
            .order_by(m.NetworkScenario.kind)
        )
    )
    found = await session.scalars(
        select(m.ScenarioResult).where(
            m.ScenarioResult.tenant_id == tenant_id, m.ScenarioResult.zone.is_(None)
        )
    )
    by_scenario: dict[UUID, list[m.ScenarioResult]] = {}
    for r in found:
        by_scenario.setdefault(r.scenario_id, []).append(r)
    return [
        s.ScenarioOut(
            id=str(row.id),
            name=row.name,
            kind=row.kind,
            solver_status=str(row.params.get("status")),
            gap=row.params.get("gap"),
            distance_method=str(row.params.get("distance", "ESTIMATE")),
            kpis=[
                s.Kpi(
                    key=r.kpi,
                    value=measured(
                        r.value,
                        r.unit,
                        "metric",
                        month(row.created_at.date()),
                        r.source_label,
                        f"network:{row.kind}",
                    ),
                )
                for r in by_scenario.get(row.id, [])
            ],
        )  # fmt: skip
        for row in rows
    ]


async def flows(session: AsyncSession, tenant_id: UUID, scenario_id: UUID) -> dict[str, Any]:
    scenario = await session.scalar(
        select(m.NetworkScenario).where(
            m.NetworkScenario.tenant_id == tenant_id, m.NetworkScenario.id == scenario_id
        )
    )
    if scenario is None:
        raise HTTPException(404, "No such scenario.")
    rows = await session.execute(
        select(m.ScenarioFlow.tier, m.ScenarioFlow.volume, m.ScenarioFlow.unit,
               func.ST_AsGeoJSON(m.ScenarioFlow.geom))
        .where(m.ScenarioFlow.tenant_id == tenant_id, m.ScenarioFlow.scenario_id == scenario_id)
    )  # fmt: skip
    features = [
        {"type": "Feature", "geometry": json.loads(geom) if geom else None,
         "properties": {"tier": tier, "volume": volume, "unit": unit}}
        for tier, volume, unit, geom in rows.all()
    ]  # fmt: skip
    return {
        "type": "FeatureCollection", "features": features,
        "properties": {"scenario": scenario.kind, "label": scenario.source_label,
                       "distance": "ESTIMATE: straight line times a circuity factor"},
    }  # fmt: skip


def waterfall(found: list[s.ScenarioOut], kind: str) -> list[s.Kpi]:
    for scenario in found:
        if scenario.kind == kind:
            return [k for k in scenario.kpis if k.key in COMPONENTS]
    raise HTTPException(404, "No such scenario kind.")


async def montecarlo(session: AsyncSession, tenant_id: UUID) -> list[s.MonteCarloRow]:
    rows = await session.execute(
        select(m.MonteCarloSummary, m.NetworkScenario.kind, m.NetworkScenario.source_label)
        .join(m.NetworkScenario, m.NetworkScenario.id == m.MonteCarloSummary.scenario_id)
        .where(m.MonteCarloSummary.tenant_id == tenant_id)
        .order_by(m.NetworkScenario.kind, m.MonteCarloSummary.metric)
    )
    return [
        s.MonteCarloRow(kind=kind, metric=r.metric, unit=r.unit, mean=r.mean, p05=r.p05,
                        p50=r.p50, p95=r.p95, runs=r.runs, label=label_of(label))
        for r, kind, label in rows.all()
    ]  # fmt: skip


def panel(tenant_id: UUID, name: str) -> pd.DataFrame:
    table = results.frame(tenant_id, "network", name)
    if table is None:
        raise HTTPException(404, "The network comparison has not been run yet.")
    return table


def tornado(tenant_id: UUID, kind: str | None) -> list[s.TornadoRow]:
    table = panel(tenant_id, "tornado")
    if kind:
        table = table[table["kind"] == kind]
    return [s.TornadoRow(label=label_of(r.pop("source_label")), **r)
            for r in table.to_dict("records")]  # fmt: skip


def frontier(tenant_id: UUID) -> list[s.FrontierPoint]:
    return [s.FrontierPoint(label=label_of(r.pop("source_label")), **r)
            for r in panel(tenant_id, "frontier").to_dict("records")]  # fmt: skip


def zones(tenant_id: UUID) -> list[s.ZoneRow]:
    return [
        s.ZoneRow(district=r["district"], cost_a=r["A"], cost_b=r["B"], cost_c=r["C"],
                  winner=r["winner"], reason=r["reason"], label=label_of(r["source_label"]))
        for r in panel(tenant_id, "zones").to_dict("records")
    ]  # fmt: skip


def topsis(tenant_id: UUID, weights: dict[str, float] | None) -> s.TopsisResult:
    table = panel(tenant_id, "decision_table").set_index("kind")
    chosen = dict(decide.WEIGHTS)
    if weights:
        unknown = set(weights) - set(decide.CRITERIA)
        if unknown:
            raise HTTPException(422, f"Unknown criteria: {', '.join(sorted(unknown))}.")
        if any(v < 0 for v in weights.values()) or sum(weights.values()) <= 0:
            raise HTTPException(422, "Weights must be zero or more and not all zero.")
        chosen.update(weights)
    score = decide.topsis(table, chosen)
    ranking = [
        {"kind": k, "closeness": round(float(v), 4),
         **{c: float(table.loc[k, c]) for c in decide.CRITERIA}}
        for k, v in score.items()
    ]  # fmt: skip
    return s.TopsisResult(
        ranking=ranking, weights=chosen, winner_changes=decide.thresholds(table, chosen),
        criteria={c: "higher is better" if up else "lower is better"
                  for c, up in decide.CRITERIA.items()},
        label=label_of(str(table["source_label"].iat[0])),
    )  # fmt: skip
