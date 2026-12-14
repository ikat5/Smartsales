from datetime import date
from typing import Literal
from uuid import UUID

from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class LegOut(Schema):
    position: int
    kind: str
    origin: str
    destination: str
    km: float
    kg: float
    m3: float


class TripOut(Schema):
    scenario: Literal["baseline", "plan"]
    trip: int
    truck: str
    weekday: int
    hired: bool
    legs: list[LegOut]
    label: SourceLabel
    distance_method: str


class LoadPlanOut(Schema):
    trip_id: UUID
    truck_type: str
    week: date
    cost: Measured
    weight_kg: float
    volume_m3: float
    weight_fill_pct: float
    volume_fill_pct: float
    stops: list[str]
    pickups: list[str]
    cartons_by_sku: dict[str, float]
