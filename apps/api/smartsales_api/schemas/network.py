from typing import Any

from pydantic import Field

from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class Kpi(Schema):
    key: str
    value: Measured


class ScenarioOut(Schema):
    id: str
    name: str
    kind: str
    solver_status: str
    gap: float | None
    distance_method: str
    kpis: list[Kpi]


class MonteCarloRow(Schema):
    kind: str
    metric: str
    unit: str
    mean: float
    p05: float
    p50: float
    p95: float
    runs: int
    label: SourceLabel


class TornadoRow(Schema):
    kind: str
    input: str
    low: float
    base: float
    high: float
    swing: float
    unit: str
    label: SourceLabel


class FrontierPoint(Schema):
    variant: str
    z: float
    cost_per_carton: float
    fill_rate: float
    efficient: bool
    label: SourceLabel


class ZoneRow(Schema):
    district: str
    cost_a: float
    cost_b: float
    cost_c: float
    winner: str
    reason: str
    label: SourceLabel


class TopsisRequest(Schema):
    weights: dict[str, float] = Field(
        description="cost, service, risk, working_capital, control, co2"
    )


class TopsisResult(Schema):
    ranking: list[dict[str, Any]]
    weights: dict[str, float]
    winner_changes: list[dict[str, Any]]
    criteria: dict[str, str]
    label: SourceLabel
