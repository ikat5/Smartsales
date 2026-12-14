from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class JobAccepted(Schema):
    job_id: UUID


class ModelVersion(Schema):
    name: str
    version: str
    licence: str


class AppConfig(Schema):
    current_plan_id: UUID | None  # published plan, else the newest version
    districts: list[str]  # districts that have shops, for filter menus
    business_date: date
    timezone: str
    source_labels: list[SourceLabel]
    number_types: list[str]
    models: list[ModelVersion]


class Dataset(Schema):
    key: str
    name: str
    source: str
    licence: str
    label: SourceLabel
    used_for: str
    limitation: str


class ProductOut(Schema):
    id: UUID
    sku_no: int
    name: str
    category: str
    pack_size: str
    units_per_carton: int
    price: Measured
    shelf_life_months: int


class ParameterOut(Schema):
    key: str
    value: Measured
    tag: Literal["VERIFIED", "ASSUMPTION"]
    source_text: str
    editable: bool
    updated_at: datetime


class ParameterUpdate(Schema):
    value: float
    reason: str = Field(min_length=1, max_length=500)


class AuditEntry(Schema):
    id: int
    at: datetime
    actor_name: str
    actor_role: str
    action: str
    entity_type: str
    entity_id: str
    reason: str | None
    before: dict[str, Any] | None
    after: dict[str, Any] | None
