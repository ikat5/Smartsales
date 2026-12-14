"""All tables. Reference geography has no tenant; everything else carries tenant_id."""

from datetime import date, datetime
from typing import Any
from uuid import UUID, uuid4

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    MetaData,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

ROLES = ("owner", "manager", "planner", "salesman", "admin", "auditor")
JOB_KINDS = (
    "import", "clean", "forecast", "allocate", "optimize_routes", "export", "network", "trucks",
)  # fmt: skip
JOB_STATUSES = (
    "queued",
    "running",
    "cancelling",
    "cancelled",
    "failed",
    "succeeded",
    "succeeded_with_fallback",
)
PLAN_STATUSES = ("draft", "pending_approval", "approved", "published", "superseded")


def one_of(column: str, values: tuple[str, ...]) -> CheckConstraint:
    listed = ", ".join(f"'{v}'" for v in values)
    return CheckConstraint(f"{column} in ({listed})", name=column)


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "pk": "pk_%(table_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "ix": "ix_%(table_name)s_%(column_0_name)s",
        }
    )
    type_annotation_map = {
        str: Text,
        UUID: Uuid,
        datetime: DateTime(timezone=True),
        date: Date,
        dict[str, Any]: JSONB,
        list[str]: ARRAY(Text),
    }


class Row(Base):
    __abstract__ = True
    id: Mapped[UUID] = mapped_column(
        primary_key=True, default=uuid4, server_default=func.gen_random_uuid()
    )


class TenantRow(Row):
    __abstract__ = True
    tenant_id: Mapped[UUID] = mapped_column(ForeignKey("tenants.id"), index=True)


def created() -> Mapped[datetime]:
    return mapped_column(server_default=func.now())


def point() -> Mapped[WKBElement | None]:
    return mapped_column(Geometry("POINT", srid=4326))


def area() -> Mapped[WKBElement | None]:
    return mapped_column(Geometry("MULTIPOLYGON", srid=4326))


def line() -> Mapped[WKBElement | None]:
    return mapped_column(Geometry("LINESTRING", srid=4326))


def child(target: str, nullable: bool = False) -> Mapped[Any]:
    return mapped_column(ForeignKey(target, ondelete="CASCADE"), index=True, nullable=nullable)


# --- platform -------------------------------------------------------------------------------


class Tenant(Row):
    __tablename__ = "tenants"
    name: Mapped[str] = mapped_column(unique=True)
    plan: Mapped[str] = mapped_column(server_default="demo")
    locale: Mapped[str] = mapped_column(server_default="en")


class User(TenantRow):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "roles <@ array[" + ", ".join(f"'{r}'" for r in ROLES) + "]::text[]", name="roles"
        ),
    )
    email: Mapped[str] = mapped_column(unique=True)  # stored lower-case
    name: Mapped[str]
    password_hash: Mapped[str]
    roles: Mapped[list[str]]
    locale: Mapped[str] = mapped_column(server_default="en")
    digit_pref: Mapped[str] = mapped_column(server_default="latn")
    is_active: Mapped[bool] = mapped_column(server_default=text("true"))


class UserTerritoryScope(TenantRow):
    __tablename__ = "user_territory_scope"
    __table_args__ = (UniqueConstraint("user_id", "territory_id"),)
    user_id: Mapped[UUID] = child("users.id")
    territory_id: Mapped[UUID] = child("territories.id")


class RefreshToken(TenantRow):
    __tablename__ = "refresh_tokens"
    user_id: Mapped[UUID] = child("users.id")
    family_id: Mapped[UUID] = mapped_column(index=True)
    token_hash: Mapped[str] = mapped_column(unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = created()


class AuditLog(Base):
    """Append-only: a database trigger refuses UPDATE, DELETE and TRUNCATE."""

    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    tenant_id: Mapped[UUID] = mapped_column(index=True)
    at: Mapped[datetime] = created()
    actor_id: Mapped[UUID | None]
    actor_name: Mapped[str]
    actor_role: Mapped[str]
    action: Mapped[str]
    entity_type: Mapped[str]
    entity_id: Mapped[str]
    reason: Mapped[str | None]
    before: Mapped[dict[str, Any] | None]
    after: Mapped[dict[str, Any] | None]


class Job(TenantRow):
    __tablename__ = "jobs"
    __table_args__ = (one_of("kind", JOB_KINDS), one_of("status", JOB_STATUSES))
    kind: Mapped[str]
    status: Mapped[str] = mapped_column(server_default="queued", index=True)
    progress: Mapped[float] = mapped_column(server_default="0")
    stage: Mapped[str | None]
    cancel_requested: Mapped[bool] = mapped_column(server_default=text("false"))
    params: Mapped[dict[str, Any]] = mapped_column(server_default=text("'{}'::jsonb"))
    result_ref: Mapped[dict[str, Any] | None]
    error: Mapped[dict[str, Any] | None]
    time_limit_s: Mapped[int] = mapped_column(server_default="900")
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = created()
    started_at: Mapped[datetime | None]
    heartbeat_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]


class Parameter(TenantRow):
    __tablename__ = "parameters"
    __table_args__ = (
        UniqueConstraint("tenant_id", "key"),
        one_of("tag", ("VERIFIED", "ASSUMPTION")),
    )
    key: Mapped[str]
    value: Mapped[dict[str, Any]]  # {"v": number or object}
    unit: Mapped[str]
    source: Mapped[str]
    tag: Mapped[str]
    editable: Mapped[bool] = mapped_column(server_default=text("true"))
    updated_at: Mapped[datetime] = created()


class ModelRegistry(Row):
    __tablename__ = "model_registry"
    __table_args__ = (UniqueConstraint("name", "version"),)
    name: Mapped[str]
    version: Mapped[str]
    path: Mapped[str]
    metrics: Mapped[dict[str, Any]]
    licence: Mapped[str]
    git_commit: Mapped[str]
    data_version: Mapped[str]
    is_active: Mapped[bool] = mapped_column(server_default=text("false"))
    created_at: Mapped[datetime] = created()


# --- geography and master data --------------------------------------------------------------


class District(Row):
    __tablename__ = "districts"
    name: Mapped[str] = mapped_column(unique=True)
    division: Mapped[str]
    population: Mapped[float]
    source_label: Mapped[str]
    geom: Mapped[WKBElement | None] = area()


class Upazila(Row):
    __tablename__ = "upazilas"
    __table_args__ = (UniqueConstraint("district_id", "name"),)
    district_id: Mapped[UUID] = child("districts.id")
    name: Mapped[str]
    population: Mapped[float]
    source_label: Mapped[str]
    geom: Mapped[WKBElement | None] = area()


class Distributor(TenantRow):
    __tablename__ = "distributors"
    __table_args__ = (
        UniqueConstraint("tenant_id", "code"),
        one_of("tier", ("end", "middle", "hub")),
    )
    code: Mapped[str]
    tier: Mapped[str]
    district_id: Mapped[UUID | None] = mapped_column(ForeignKey("districts.id"))
    shop_count: Mapped[int]
    capacity: Mapped[float | None]
    capacity_unit: Mapped[str | None]
    margin_pct: Mapped[float | None]
    source_label: Mapped[str]
    geom: Mapped[WKBElement | None] = point()


class Depot(TenantRow):
    __tablename__ = "depots"
    __table_args__ = (
        UniqueConstraint("tenant_id", "name"),
        one_of("kind", ("factory", "depot", "hub")),
    )
    name: Mapped[str]
    kind: Mapped[str]
    source_label: Mapped[str]
    geom: Mapped[WKBElement | None] = point()


class Product(TenantRow):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("tenant_id", "sku_no"),)
    sku_no: Mapped[int]
    name: Mapped[str]
    category: Mapped[str]
    season_group: Mapped[str]
    pack_size: Mapped[str]
    units_per_carton: Mapped[int]
    carton_weight_kg: Mapped[float]
    carton_volume_m3: Mapped[float]
    price_bdt: Mapped[float]
    shelf_life_months: Mapped[int]
    source_label: Mapped[str]


class Shop(TenantRow):
    """Demo districts only; all national shops stay in parquet."""

    __tablename__ = "shops"
    __table_args__ = (UniqueConstraint("tenant_id", "code"),)
    code: Mapped[str]
    district_id: Mapped[UUID] = mapped_column(ForeignKey("districts.id"), index=True)
    upazila_id: Mapped[UUID | None] = mapped_column(ForeignKey("upazilas.id"))
    distributor_id: Mapped[UUID | None] = mapped_column(ForeignKey("distributors.id"), index=True)
    shop_type: Mapped[str | None]
    importance: Mapped[str | None]
    visits_per_month: Mapped[float]
    visits_source: Mapped[str]
    gps_quality: Mapped[str]
    population_1km: Mapped[float | None]
    source_label: Mapped[str]
    geom: Mapped[WKBElement | None] = point()


class ShopAggregate(TenantRow):
    __tablename__ = "shop_aggregates"
    __table_args__ = (UniqueConstraint("tenant_id", "district_id", "shop_type"),)
    district_id: Mapped[UUID] = mapped_column(ForeignKey("districts.id"))
    shop_type: Mapped[str]
    shop_count: Mapped[int]
    source_label: Mapped[str]


class Salesman(TenantRow):
    __tablename__ = "salesmen"
    __table_args__ = (UniqueConstraint("tenant_id", "name"),)
    name: Mapped[str]
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    distributor_id: Mapped[UUID | None] = mapped_column(ForeignKey("distributors.id"))
    source_label: Mapped[str]


# --- plans, forecasts, targets --------------------------------------------------------------


class PlanVersion(TenantRow):
    __tablename__ = "plan_versions"
    __table_args__ = (one_of("status", PLAN_STATUSES),)
    name: Mapped[str]
    period: Mapped[date]
    status: Mapped[str] = mapped_column(server_default="draft")
    etag: Mapped[int] = mapped_column(server_default="1")
    parent_id: Mapped[UUID | None] = mapped_column(ForeignKey("plan_versions.id"))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    approved_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = created()
    updated_at: Mapped[datetime] = created()


class Forecast(TenantRow):
    __tablename__ = "forecasts"
    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "product_id",
            "district_id",
            "month",
            "horizon",
            "scenario",
            "model_version",
        ),
        CheckConstraint("horizon in (1, 2)", name="horizon"),
    )
    product_id: Mapped[UUID] = child("products.id")
    district_id: Mapped[UUID] = child("districts.id")
    month: Mapped[date]
    horizon: Mapped[int]
    scenario: Mapped[str]
    p10: Mapped[float]
    p50: Mapped[float]
    p90: Mapped[float]
    unit: Mapped[str]
    number_type: Mapped[str] = mapped_column(server_default="forecast_demand")
    model_version: Mapped[str]
    source_label: Mapped[str]


class ForecastBacktest(TenantRow):
    __tablename__ = "forecast_backtests"
    model: Mapped[str]
    metric: Mapped[str]
    value: Mapped[float]
    dataset: Mapped[str]
    horizon: Mapped[int]
    label: Mapped[str]


class Target(TenantRow):
    __tablename__ = "targets"
    __table_args__ = (UniqueConstraint("plan_version_id", "shop_id", "product_id"),)
    plan_version_id: Mapped[UUID] = child("plan_versions.id")
    shop_id: Mapped[UUID] = child("shops.id")
    product_id: Mapped[UUID] = child("products.id")
    month: Mapped[date]
    value: Mapped[float]
    unit: Mapped[str]
    number_type: Mapped[str]
    source_label: Mapped[str]
    etag: Mapped[int] = mapped_column(server_default="1")


class TargetLedgerStep(TenantRow):
    __tablename__ = "target_ledger_steps"
    __table_args__ = (UniqueConstraint("target_id", "position"),)
    target_id: Mapped[UUID] = child("targets.id")
    position: Mapped[int]
    step: Mapped[str]
    value: Mapped[float]
    actor_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str | None]


class TargetShap(TenantRow):
    __tablename__ = "target_shap"
    __table_args__ = (UniqueConstraint("target_id", "rank"),)
    target_id: Mapped[UUID] = child("targets.id")
    rank: Mapped[int]
    feature: Mapped[str]
    contribution: Mapped[float]


# --- territories and beats ------------------------------------------------------------------


class Territory(TenantRow):
    __tablename__ = "territories"
    __table_args__ = (UniqueConstraint("tenant_id", "name"),)
    name: Mapped[str]
    district_id: Mapped[UUID] = mapped_column(ForeignKey("districts.id"))
    distributor_id: Mapped[UUID | None] = mapped_column(ForeignKey("distributors.id"))
    salesman_id: Mapped[UUID | None] = mapped_column(ForeignKey("salesmen.id"))
    geom: Mapped[WKBElement | None] = area()


class TerritoryShop(TenantRow):
    __tablename__ = "territory_shops"
    __table_args__ = (UniqueConstraint("territory_id", "shop_id"),)
    territory_id: Mapped[UUID] = child("territories.id")
    shop_id: Mapped[UUID] = child("shops.id")


class Beat(TenantRow):
    __tablename__ = "beats"
    __table_args__ = (UniqueConstraint("territory_id", "visit_date"),)
    territory_id: Mapped[UUID] = child("territories.id")
    salesman_id: Mapped[UUID | None] = mapped_column(ForeignKey("salesmen.id"))
    visit_date: Mapped[date]
    distance_km: Mapped[float]
    duration_min: Mapped[float]
    used_fallback: Mapped[bool] = mapped_column(server_default=text("false"))
    path: Mapped[WKBElement | None] = line()


class BeatVisit(TenantRow):
    __tablename__ = "beat_visits"
    __table_args__ = (UniqueConstraint("beat_id", "position"),)
    beat_id: Mapped[UUID] = child("beats.id")
    shop_id: Mapped[UUID] = child("shops.id")
    position: Mapped[int]
    arrival_min: Mapped[float]
    service_min: Mapped[float]


# --- distribution network and trucks --------------------------------------------------------


class NetworkScenario(TenantRow):
    __tablename__ = "network_scenarios"
    __table_args__ = (one_of("kind", ("A", "B", "C")),)
    name: Mapped[str]
    kind: Mapped[str]
    params: Mapped[dict[str, Any]]
    source_label: Mapped[str]
    created_at: Mapped[datetime] = created()


class ScenarioResult(TenantRow):
    __tablename__ = "scenario_results"
    scenario_id: Mapped[UUID] = child("network_scenarios.id")
    kpi: Mapped[str]
    zone: Mapped[str | None]
    value: Mapped[float]
    unit: Mapped[str]
    source_label: Mapped[str]


class ScenarioFlow(TenantRow):
    __tablename__ = "scenario_flows"
    scenario_id: Mapped[UUID] = child("network_scenarios.id")
    tier: Mapped[str]
    volume: Mapped[float]
    unit: Mapped[str]
    geom: Mapped[WKBElement | None] = line()


class MonteCarloSummary(TenantRow):
    __tablename__ = "montecarlo_summaries"
    scenario_id: Mapped[UUID] = child("network_scenarios.id")
    metric: Mapped[str]
    mean: Mapped[float]
    p05: Mapped[float]
    p50: Mapped[float]
    p95: Mapped[float]
    unit: Mapped[str]
    runs: Mapped[int]


class Trip(TenantRow):
    __tablename__ = "trips"
    truck_type: Mapped[str]
    week: Mapped[date]
    cost_bdt: Mapped[float]
    source_label: Mapped[str]


class TripLeg(TenantRow):
    __tablename__ = "trip_legs"
    __table_args__ = (UniqueConstraint("trip_id", "position"), one_of("kind", ("loaded", "empty")))
    trip_id: Mapped[UUID] = child("trips.id")
    position: Mapped[int]
    kind: Mapped[str]
    origin: Mapped[str]
    destination: Mapped[str]
    distance_km: Mapped[float]
    load_kg: Mapped[float]
    load_m3: Mapped[float]
    geom: Mapped[WKBElement | None] = line()


class LoadPlan(TenantRow):
    __tablename__ = "load_plans"
    trip_id: Mapped[UUID] = child("trips.id")
    weight_kg: Mapped[float]
    volume_m3: Mapped[float]
    weight_fill_pct: Mapped[float]
    volume_fill_pct: Mapped[float]
    contents: Mapped[dict[str, Any]]


class ManualReview(TenantRow):
    __tablename__ = "manual_review"
    source_table: Mapped[str]
    row_number: Mapped[int]
    shop_code: Mapped[str | None]
    reason: Mapped[str]
    row: Mapped[dict[str, Any]]
