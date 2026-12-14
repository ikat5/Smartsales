from datetime import date
from uuid import UUID

from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class ProductRef(Schema):
    id: UUID
    sku_no: int
    name: str


class ForecastOut(Schema):
    product: ProductRef
    district: str
    district_id: UUID
    month: date
    horizon: int
    scenario: str
    demand: Measured  # P50 with the P10-P90 range
    model_version: str


class LeaderboardRow(Schema):
    dataset: str
    label: SourceLabel
    horizon: int
    model: str
    wape: float | None
    mase: float | None
    bias: float | None
    pinball: float | None
    coverage: float | None
    passes_rule: bool
    chosen: bool


class Drivers(Schema):
    product: str
    district: str
    month: date
    scenario: str
    chosen_model: str
    explained_model: str
    texts: list[str]
    note: str | None
    label: SourceLabel


class MapValue(Schema):
    district: str
    district_id: UUID
    value: Measured
