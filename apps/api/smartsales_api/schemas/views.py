"""Screens the frontend needs that are built from data already in the database or result files."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from smartsales_api.schemas.beats import BeatOut, TerritoryOut
from smartsales_api.schemas.common import Schema
from smartsales_api.schemas.values import Measured, SourceLabel


class ProfileUpdate(Schema):
    locale: Literal["en", "bn"] | None = None
    digit_pref: Literal["latn", "beng"] | None = None


class ApprovalOut(Schema):
    """One step of a plan's approval history, read from the audit log."""

    id: int
    action: str
    actor_name: str
    actor_role: str
    reason: str | None
    at: datetime
    from_status: str | None
    to_status: str | None


class ChecklistItem(Schema):
    key: Literal["targets_ready", "overrides_have_reason", "flagged_salesmen", "manual_review"]
    ok: bool
    count: int


class Overview(Schema):
    plan_id: UUID | None
    plan_name: str | None
    plan_status: str | None
    total_target: Measured | None
    shops_with_target: int
    overrides: int
    flagged_salesmen: int
    # Company-wide forecast for the plan month; targets may cover fewer districts.
    forecast_plan_month: Measured | None
    forecast_trend: list[Measured]
    deferred_visits: int
    plans_awaiting_approval: int
    manual_review_rows: int


class LatLng(Schema):
    lat: float
    lng: float


class ShopOut(Schema):
    id: UUID
    code: str
    district: str
    distributor: str | None
    shop_type: str | None
    importance: str | None
    visits_per_month: float
    gps_quality: str
    location: LatLng | None
    territory_id: UUID | None
    territory: str | None
    label: SourceLabel


class SalesmanOut(Schema):
    id: UUID
    name: str
    distributor: str | None
    territories: list[TerritoryOut]
    label: SourceLabel


class TodayOut(Schema):
    date: date
    salesman: str
    territories: list[TerritoryOut]
    beat: BeatOut | None
    month_target: Measured | None
    note: str | None
