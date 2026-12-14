from datetime import date
from uuid import UUID

from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class TerritoryOut(Schema):
    id: UUID
    name: str
    district: str
    distributor: str | None
    salesman: str | None
    shops: int
    area: dict[str, object] | None  # GeoJSON polygon
    label: SourceLabel  # drawn by the B8 optimiser on SYNTHETIC workload


class VisitOut(Schema):
    position: int
    shop_code: str
    arrival_min: float
    service_min: float


class BeatOut(Schema):
    id: UUID
    territory: str
    salesman: str | None
    visit_date: date
    distance: Measured
    duration: Measured
    used_fallback: bool
    visits: list[VisitOut]


class CompareMetric(Schema):
    metric: str
    today: Measured
    plan: Measured


class DeferredVisit(Schema):
    territory: str
    weekday: int
    shop_code: str
    reason: str
    label: SourceLabel
