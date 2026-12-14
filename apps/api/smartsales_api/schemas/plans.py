from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import Field

from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class PlanOut(Schema):
    id: UUID
    name: str
    period: date
    status: str
    etag: int
    parent_id: UUID | None
    created_at: datetime
    updated_at: datetime
    has_targets: bool


class PlanCreate(Schema):
    name: str = Field(min_length=1, max_length=120)
    parent_id: UUID | None = None  # copy targets and overrides from this version


class PlanAction(Schema):
    reason: str = Field(min_length=1, max_length=500)


class PlanKpis(Schema):
    plan_id: UUID
    total_units: Measured
    shops_with_target: int
    overrides: int
    gini_by_district: dict[str, float]
    flagged_salesmen: int


class PlanComparison(Schema):
    base: PlanKpis
    other: PlanKpis
    changed_targets: int


class LedgerStep(Schema):
    position: int
    step: str
    value: float


class ShopTarget(Schema):
    id: UUID
    shop_code: str
    district: str
    distributor: str
    salesman: str | None
    product: int
    target: Measured
    last_sales: Measured
    potential: float
    etag: int
    overridden: bool


class ShapReason(Schema):
    rank: int
    feature: str
    contribution: float
    label_en: str
    label_bn: str


class TargetDetail(ShopTarget):
    ledger: list[LedgerStep]
    override_reason: str | None
    card_en: str
    card_bn: str
    reasons: list[ShapReason]
    reasons_note: str


class OverrideRequest(Schema):
    value: int = Field(ge=0, le=1_000_000)
    reason: str = Field(min_length=1, max_length=500)


class SalesmanTarget(Schema):
    salesman: str
    district: str
    product: int
    shops: int
    target: Measured


class FairnessRow(Schema):
    salesman: str
    area: str  # the territory the salesman covers
    district: str
    target_units: float
    potential: float
    ratio_to_average: float
    flag: Literal["above", "below", ""]
    label: SourceLabel
