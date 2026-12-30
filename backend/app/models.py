"""Core schema (master prompt section 5). SRID 4326, GiST on geometries, company-first composite indexes.

Company-owned tables carry `company_id`. Public reference rows (e.g. the Mendeley shop universe,
seed cost items) use company_id NULL; queries must filter `company_id IS NULL OR company_id = :cid`.
"""
import uuid
from datetime import date, datetime, time

from geoalchemy2 import Geometry
from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, Numeric,
    String, Text, Time, UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

SOURCE_TAGS = ("real", "estimated", "simulated", "quote_needed", "benchmark")


class Base(DeclarativeBase):
    pass


def _tag() -> Mapped[str]:
    return mapped_column(String(16), nullable=False)


def _created() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- Geography ----------
class AdminUnit(Base):
    __tablename__ = "admin_units"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    level: Mapped[str] = mapped_column(String(20), index=True)  # division|district|upazila|city_corporation|union|pourashava|ward
    name: Mapped[str] = mapped_column(String(120))
    name_bn: Mapped[str | None] = mapped_column(String(120))
    bbs_code: Mapped[str | None] = mapped_column(String(16), index=True)
    cod_pcode: Mapped[str | None] = mapped_column(String(24))
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("admin_units.id"), index=True)
    district_id: Mapped[str | None] = mapped_column(String(32), index=True)
    upazila_id: Mapped[str | None] = mapped_column(String(32), index=True)
    zone: Mapped[str | None] = mapped_column(String(4))
    is_base_unit: Mapped[bool] = mapped_column(Boolean, default=False)
    population: Mapped[int | None] = mapped_column(Integer)
    pop_female: Mapped[int | None] = mapped_column(Integer)
    pop_male: Mapped[int | None] = mapped_column(Integer)
    pop_tag: Mapped[str | None] = mapped_column(String(16))
    pop_source: Mapped[str | None] = mapped_column(Text)
    area_km2: Mapped[float | None] = mapped_column(Float)
    stats: Mapped[dict] = mapped_column(JSONB, default=dict)  # indicator -> {value, unit, tag, source, as_of}
    geom_tag: Mapped[str] = _tag()
    geom_source: Mapped[str | None] = mapped_column(Text)
    geom = mapped_column(Geometry("MULTIPOLYGON", srid=4326))
    centroid = mapped_column(Geometry("POINT", srid=4326))


class H3Cell(Base):
    __tablename__ = "h3_cells"
    h3: Mapped[str] = mapped_column(String(16), primary_key=True)
    resolution: Mapped[int] = mapped_column(Integer, default=8)
    union_or_ward_id: Mapped[str] = mapped_column(ForeignKey("admin_units.id"), index=True)
    upazila_id: Mapped[str] = mapped_column(String(32), index=True)
    district_id: Mapped[str] = mapped_column(String(32))
    zone: Mapped[str | None] = mapped_column(String(4))
    features: Mapped[dict] = mapped_column(JSONB)
    feature_tags: Mapped[dict] = mapped_column(JSONB)  # feature -> source tag
    geom = mapped_column(Geometry("POLYGON", srid=4326))
    centroid = mapped_column(Geometry("POINT", srid=4326))


class Locality(Base):
    __tablename__ = "localities"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    osm_id: Mapped[str] = mapped_column(String(24), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    name_bn: Mapped[str | None] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(32), index=True)
    union_or_ward_id: Mapped[str | None] = mapped_column(String(32), index=True)
    upazila_id: Mapped[str | None] = mapped_column(String(32))
    source_tag: Mapped[str] = _tag()
    geom = mapped_column(Geometry("POINT", srid=4326))


class Poi(Base):
    __tablename__ = "pois"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    osm_id: Mapped[str] = mapped_column(String(24), unique=True)
    category: Mapped[str] = mapped_column(String(32), index=True)
    name: Mapped[str | None] = mapped_column(String(200))
    tags: Mapped[dict] = mapped_column(JSONB)
    h3: Mapped[str | None] = mapped_column(String(16), index=True)
    union_or_ward_id: Mapped[str | None] = mapped_column(String(32), index=True)
    source_tag: Mapped[str] = _tag()
    geom = mapped_column(Geometry("POINT", srid=4326))


class FloodPolygon(Base):
    __tablename__ = "flood_polygons"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event: Mapped[str] = mapped_column(String(64), index=True)
    observed_date: Mapped[date | None] = mapped_column(Date)
    source: Mapped[str] = mapped_column(Text)
    source_tag: Mapped[str] = _tag()
    geom = mapped_column(Geometry("MULTIPOLYGON", srid=4326))


class Ghat(Base):
    __tablename__ = "ghats"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    osm_id: Mapped[str] = mapped_column(String(24), unique=True)
    name: Mapped[str | None] = mapped_column(String(200))
    union_or_ward_id: Mapped[str | None] = mapped_column(String(32), index=True)
    source_tag: Mapped[str] = _tag()
    geom = mapped_column(Geometry("POINT", srid=4326))


# ---------- Context ----------
class WeatherDaily(Base):
    __tablename__ = "weather_daily"
    upazila_id: Mapped[str] = mapped_column(ForeignKey("admin_units.id"), primary_key=True)
    date: Mapped[date] = mapped_column(Date, primary_key=True)
    tmin_c: Mapped[float | None] = mapped_column(Float)
    tmax_c: Mapped[float | None] = mapped_column(Float)
    humidity_pct: Mapped[float | None] = mapped_column(Float)
    rain_mm: Mapped[float | None] = mapped_column(Float)
    solar_kwh_m2: Mapped[float | None] = mapped_column(Float)
    source_tag: Mapped[str] = _tag()
    # migration 0022, filled by app/collect/weather.py; empty on the rows of the first import
    tavg_c: Mapped[float | None] = mapped_column(Float)
    wind_kmh: Mapped[float | None] = mapped_column(Float)  # the strongest wind of the day
    weather_code: Mapped[int | None] = mapped_column(Integer)  # WMO code
    cloud_pct: Mapped[float | None] = mapped_column(Float)
    uv_index: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str | None] = mapped_column(String(40))
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WeatherForecast(Base):
    """What was forecast, and when. Never mixed with `weather_daily`: a model may only use what was known on its day."""
    __tablename__ = "weather_forecasts"
    upazila_id: Mapped[str] = mapped_column(ForeignKey("admin_units.id"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)  # the day it is about
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)  # when we asked
    tmin_c: Mapped[float | None] = mapped_column(Float)
    tmax_c: Mapped[float | None] = mapped_column(Float)
    tavg_c: Mapped[float | None] = mapped_column(Float)
    humidity_pct: Mapped[float | None] = mapped_column(Float)
    rain_mm: Mapped[float | None] = mapped_column(Float)
    wind_kmh: Mapped[float | None] = mapped_column(Float)
    weather_code: Mapped[int | None] = mapped_column(Integer)
    cloud_pct: Mapped[float | None] = mapped_column(Float)
    uv_index: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str] = mapped_column(String(40))
    source_tag: Mapped[str] = _tag()


class CalendarDay(Base):
    """One row per day, worked out from `calendar_events` and config (app/collect/calendar.py), never typed in. Empty: not known for that year."""
    __tablename__ = "calendar_days"
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    year: Mapped[int] = mapped_column(Integer)
    month: Mapped[int] = mapped_column(Integer)
    iso_year: Mapped[int] = mapped_column(Integer)
    iso_week: Mapped[int] = mapped_column(Integer)
    weekday: Mapped[int] = mapped_column(Integer)  # Monday = 0
    weekend: Mapped[bool] = mapped_column(Boolean)  # Friday and Saturday
    bn_year: Mapped[int] = mapped_column(Integer)
    bn_month: Mapped[int] = mapped_column(Integer)  # Boishakh = 1
    bn_day: Mapped[int] = mapped_column(Integer)
    season: Mapped[str] = mapped_column(String(12))  # the six Bengali seasons
    climate: Mapped[str] = mapped_column(String(12))  # summer | monsoon | autumn | winter
    ramadan: Mapped[bool | None] = mapped_column(Boolean)
    eid: Mapped[bool | None] = mapped_column(Boolean)
    pohela_boishakh: Mapped[bool | None] = mapped_column(Boolean)
    durga_puja: Mapped[bool | None] = mapped_column(Boolean)
    holiday: Mapped[str | None] = mapped_column(String(80))
    days_to: Mapped[dict] = mapped_column(JSONB)  # {event: days until the next one}
    days_since: Mapped[dict] = mapped_column(JSONB)
    confirmed: Mapped[bool] = mapped_column(Boolean)  # false: a moon date near this day is still expected
    source_tag: Mapped[str] = _tag()


class CalendarEvent(Base):
    __tablename__ = "calendar_events"
    __table_args__ = (UniqueConstraint("event_key", "start_date"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event_key: Mapped[str] = mapped_column(String(48), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # festival|season|run_up|academic
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(16))  # observed|expected|fixed|estimated
    source_tag: Mapped[str] = _tag()
    source: Mapped[str | None] = mapped_column(Text)


# ---------- Tenancy ----------
class Company(Base):
    __tablename__ = "companies"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    profile: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = _created()


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("email IS NOT NULL OR phone IS NOT NULL", name="ck_users_email_or_phone"),)
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    email: Mapped[str | None] = mapped_column(String(254), unique=True)  # SRs and dealers sign in by phone
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20))  # admin|company_user|production|dealer|sr|shop
    phone: Mapped[str | None] = mapped_column(String(32), unique=True)  # normalised by the login code (F2)
    # SET NULL, not CASCADE: a salesman or dealer row going away must never delete a login
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL"))
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="SET NULL"))
    shop_id: Mapped[int | None] = mapped_column(ForeignKey("shops.id", ondelete="SET NULL"))  # set when the shop is approved
    created_at: Mapped[datetime] = _created()
    news_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------- Master data ----------
class Product(Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("company_id", "sku"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    sku: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str | None] = mapped_column(String(64))
    pack_type: Mapped[str | None] = mapped_column(String(16))
    mrp: Mapped[float | None] = mapped_column(Numeric(12, 2))
    ptr: Mapped[float | None] = mapped_column(Numeric(12, 2))
    cogs: Mapped[float | None] = mapped_column(Numeric(12, 2))
    case_size: Mapped[int | None] = mapped_column(Integer)
    weight_g: Mapped[float | None] = mapped_column(Float)
    attrs: Mapped[dict] = mapped_column(JSONB, default=dict)
    source_tag: Mapped[str] = _tag()
    discontinued_on: Mapped[date | None] = mapped_column(Date)  # no longer ordered; its history stays
    brand: Mapped[str | None] = mapped_column(String(64))
    subcategory: Mapped[str | None] = mapped_column(String(64))
    launched_on: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())  # empty: older than migration 0022


class Shop(Base):
    __tablename__ = "shops"
    __table_args__ = (
        UniqueConstraint("company_id", "source", "ext_id", postgresql_nulls_not_distinct=True),
        Index("ix_shops_company_unit", "company_id", "union_or_ward_id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    source: Mapped[str] = mapped_column(String(32))  # mendeley|upload|simulator|self (approved sign-up)
    ext_id: Mapped[str] = mapped_column(String(64))
    name: Mapped[str | None] = mapped_column(String(200))
    shop_type: Mapped[str | None] = mapped_column(String(64))
    tier: Mapped[str | None] = mapped_column(String(2))
    union_or_ward_id: Mapped[str] = mapped_column(ForeignKey("admin_units.id"))
    upazila_id: Mapped[str] = mapped_column(String(32))
    h3: Mapped[str] = mapped_column(String(16))
    gps_imputed: Mapped[bool] = mapped_column(Boolean, default=False)
    attrs: Mapped[dict] = mapped_column(JSONB, default=dict)
    source_tag: Mapped[str] = _tag()
    geom = mapped_column(Geometry("POINT", srid=4326))
    owner_name: Mapped[str | None] = mapped_column(String(200))
    phone: Mapped[str | None] = mapped_column(String(32))
    credit_limit: Mapped[float | None] = mapped_column(Numeric(14, 2))  # set by the dealer; above it the order pages warn
    closed: Mapped[str | None] = mapped_column(String(10))  # temporary|permanent; empty: open
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())  # empty: older than migration 0022


class Salesman(Base):
    __tablename__ = "salesmen"
    __table_args__ = (UniqueConstraint("company_id", "ext_id"), UniqueConstraint("company_id", "phone"))
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    ext_id: Mapped[str] = mapped_column(String(64))
    name: Mapped[str | None] = mapped_column(String(200))
    base_union_or_ward_id: Mapped[str | None] = mapped_column(ForeignKey("admin_units.id"))
    attrs: Mapped[dict] = mapped_column(JSONB, default=dict)
    source_tag: Mapped[str] = _tag()
    phone: Mapped[str | None] = mapped_column(String(32))
    # the dealer who plans this salesman's days; empty = the company assigns the market itself
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="SET NULL"))
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------- Facts ----------
class SalesWeekly(Base):
    __tablename__ = "sales_weekly"
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    week_start: Mapped[date] = mapped_column(Date, primary_key=True)
    qty: Mapped[float] = mapped_column(Float)
    value: Mapped[float | None] = mapped_column(Numeric(14, 2))
    stockout_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    promo_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    source_tag: Mapped[str] = _tag()


class SalesDaily(Base):
    """Daily sales as uploaded. Their sum per Monday week is the `sales_weekly` row that the engines read."""
    __tablename__ = "sales_daily"
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    qty: Mapped[float] = mapped_column(Float)
    value: Mapped[float | None] = mapped_column(Numeric(14, 2))
    stockout_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    promo_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    source_tag: Mapped[str] = _tag()


class StockWeekly(Base):
    __tablename__ = "stock_weekly"
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    week_start: Mapped[date] = mapped_column(Date, primary_key=True)
    qty_on_hand: Mapped[float] = mapped_column(Float)
    qty_on_order: Mapped[float | None] = mapped_column(Float)  # ordered, not yet delivered
    source_tag: Mapped[str] = _tag()


class Visit(Base):
    __tablename__ = "visits"
    __table_args__ = (
        Index("ix_visits_company_salesman_ts", "company_id", "salesman_id", "visit_ts"),
        Index("ix_visits_company_left_at", "company_id", "left_at"),
        Index("ix_visits_company_visit_ts", "company_id", "visit_ts"),
        Index("ix_visits_company_shop_ts", "company_id", "shop_id", "visit_ts"),
        UniqueConstraint("company_id", "client_key", name="uq_visits_company_client_key"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    visit_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    productive: Mapped[bool | None] = mapped_column(Boolean)
    lines: Mapped[int | None] = mapped_column(Integer)
    source_tag: Mapped[str] = _tag()
    # Filled by the SR app only; uploaded visits leave them empty. Duration = left_at - visit_ts.
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    planned_min: Mapped[int | None] = mapped_column(Integer)
    order_id: Mapped[int | None] = mapped_column(
        ForeignKey("orders.id", ondelete="SET NULL", use_alter=True, name="fk_visits_order_id"))
    arrive_point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False))
    distance_m: Mapped[float | None] = mapped_column(Float)
    client_key: Mapped[str | None] = mapped_column(String(64))  # a visit without internet, sent later
    outcome: Mapped[str | None] = mapped_column(String(16))  # why there was no order
    followup_day: Mapped[date | None] = mapped_column(Date)
    comment: Mapped[str | None] = mapped_column(Text)
    # What the phone sent as proof, and what the server made of it (app/field/verdict.py). Empty on uploads and older visits.
    start_accuracy_m: Mapped[float | None] = mapped_column(Float)
    phone_start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False))
    end_accuracy_m: Mapped[float | None] = mapped_column(Float)
    end_distance_m: Mapped[float | None] = mapped_column(Float)
    phone_end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    mocked: Mapped[bool | None] = mapped_column(Boolean)
    speed_kmh: Mapped[float | None] = mapped_column(Float)  # from the position before the visit to its start
    verdict: Mapped[str | None] = mapped_column(String(12))  # verified | check | unverified | incomplete | suspicious
    verdict_why: Mapped[str | None] = mapped_column(String(16))
    decision: Mapped[str | None] = mapped_column(String(8))  # approved | refused, by the dealer; the verdict stays
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_visits_decided_by"))
    decision_note: Mapped[str | None] = mapped_column(Text)


# ---------- Costs ----------
class CostItem(Base):
    __tablename__ = "cost_items"
    __table_args__ = (UniqueConstraint("company_id", "key", postgresql_nulls_not_distinct=True),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(120))
    value: Mapped[float | None] = mapped_column(Numeric(14, 4))
    value_min: Mapped[float | None] = mapped_column(Numeric(14, 4))
    value_max: Mapped[float | None] = mapped_column(Numeric(14, 4))
    unit: Mapped[str] = mapped_column(String(48))
    source: Mapped[str] = mapped_column(Text)
    as_of: Mapped[date] = mapped_column(Date)
    tag: Mapped[str] = _tag()
    notes: Mapped[str | None] = mapped_column(Text)


class VendorQuote(Base):
    __tablename__ = "vendor_quotes"
    __table_args__ = (Index("ix_vendor_quotes_company_key", "company_id", "cost_key"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    vendor: Mapped[str] = mapped_column(String(120))
    cost_key: Mapped[str] = mapped_column(String(120))
    value: Mapped[float] = mapped_column(Numeric(14, 4))
    unit: Mapped[str] = mapped_column(String(48))
    quoted_on: Mapped[date] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)
    entered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = _created()


# ---------- Runs ----------
class EngineRun(Base):
    __tablename__ = "engine_runs"
    __table_args__ = (Index("ix_engine_runs_company_engine", "company_id", "engine", "started_at"),)
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    engine: Mapped[str] = mapped_column(String(64))
    code_version: Mapped[str] = mapped_column(String(64))
    seed: Mapped[int | None] = mapped_column(Integer)
    params: Mapped[dict] = mapped_column(JSONB, default=dict)
    inputs: Mapped[dict] = mapped_column(JSONB, default=dict)
    outputs: Mapped[dict] = mapped_column(JSONB, default=dict)
    status: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = _created()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (Index("ix_jobs_company_status", "company_id", "status"),
                      Index("ix_jobs_status_created", "status", "created_at"))
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))  # queued|running|succeeded|failed
    params: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    result: Mapped[dict | None] = mapped_column(JSONB)
    engine_run_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("engine_runs.id", ondelete="SET NULL"))
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Upload(Base):
    __tablename__ = "uploads"
    __table_args__ = (Index("ix_uploads_company_created", "company_id", "created_at"),)
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(32))  # shops|products|sales|stock|salesmen|visits
    filename: Mapped[str] = mapped_column(String(255))
    rows: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))  # rejected|validated|queued|loaded|failed
    path: Mapped[str | None] = mapped_column(Text)  # stored file, set only when the file can be loaded
    created_at: Mapped[datetime] = _created()


class DataQualityReport(Base):
    __tablename__ = "data_quality_reports"
    __table_args__ = (Index("ix_dq_company_upload", "company_id", "upload_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    upload_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("uploads.id", ondelete="CASCADE"))
    report: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = _created()


class Benchmark(Base):
    __tablename__ = "benchmarks"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    dataset: Mapped[str] = mapped_column(String(200))
    metric: Mapped[str] = mapped_column(String(32))
    value: Mapped[float | None] = mapped_column(Float)
    baseline_value: Mapped[float | None] = mapped_column(Float)
    details: Mapped[dict] = mapped_column(JSONB, default=dict)
    source_tag: Mapped[str] = _tag()
    created_at: Mapped[datetime] = _created()


class Blob(Base):
    """Engine results and the road graph (engines.run, engines.roads): files a host with a throwaway disk keeps."""
    __tablename__ = "blobs"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


# ---------- ERP (migration 0006, docs/plan/MASTER_PLAN.md section 3) ----------
# Every table below: company_id NOT NULL (cascade), source_tag NOT NULL, an index that starts with company_id.
# Quantities between the company and dealers are cartons (numeric); shop orders are pieces; products.case_size converts.
def _cid() -> Mapped[uuid.UUID]:
    return mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)


def _entered_by() -> Mapped[uuid.UUID | None]:
    return mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class RawMaterial(Base):
    __tablename__ = "raw_materials"
    __table_args__ = (UniqueConstraint("company_id", "name"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    code: Mapped[str | None] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(120))
    unit: Mapped[str] = mapped_column(String(16), server_default="kg")
    source_tag: Mapped[str] = _tag()


class ProductionDay(Base):
    __tablename__ = "production_days"
    __table_args__ = (UniqueConstraint("company_id", "day"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    manpower: Mapped[int | None] = mapped_column(Integer)  # head count, not a roster (plan decision 12)
    note: Mapped[str | None] = mapped_column(Text)
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    source_tag: Mapped[str] = _tag()


class ProductionInput(Base):
    __tablename__ = "production_inputs"
    __table_args__ = (Index("ix_production_inputs_company_day", "company_id", "production_day_id"),)
    production_day_id: Mapped[int] = mapped_column(ForeignKey("production_days.id", ondelete="CASCADE"), primary_key=True)
    raw_material_id: Mapped[int] = mapped_column(ForeignKey("raw_materials.id"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    kg: Mapped[float] = mapped_column(Numeric(14, 3))
    source_tag: Mapped[str] = _tag()


class ProductionOutput(Base):
    __tablename__ = "production_outputs"
    __table_args__ = (Index("ix_production_outputs_company_day", "company_id", "production_day_id"),)
    production_day_id: Mapped[int] = mapped_column(ForeignKey("production_days.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    cartons: Mapped[float] = mapped_column(Numeric(14, 3))
    kg: Mapped[float | None] = mapped_column(Numeric(14, 3))
    source_tag: Mapped[str] = _tag()


class StockAdjustment(Base):
    __tablename__ = "stock_adjustments"
    __table_args__ = (Index("ix_stock_adjustments_company_product_day", "company_id", "product_id", "day"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    kind: Mapped[str] = mapped_column(String(16))  # opening|damaged|count
    cartons: Mapped[float] = mapped_column(Numeric(14, 3))
    note: Mapped[str | None] = mapped_column(Text)
    source_tag: Mapped[str] = _tag()


class Dealer(Base):
    __tablename__ = "dealers"
    __table_args__ = (UniqueConstraint("company_id", "code"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    area: Mapped[str | None] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(32))
    address: Mapped[str | None] = mapped_column(Text)
    source_tag: Mapped[str] = _tag()
    point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False))  # the registered place of business
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    credit_limit: Mapped[float | None] = mapped_column(Numeric(14, 2))  # what the dealer may owe the company; empty: no limit
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # in no list any more; the history stays


class Lifting(Base):
    """Primary sale: cartons the company sends to a dealer. The dealer may be unknown in client delivery files."""
    __tablename__ = "liftings"
    __table_args__ = (
        Index("ix_liftings_company_day", "company_id", "day"),
        Index("ix_liftings_company_product_day", "company_id", "product_id", "day"),
        Index("ix_liftings_company_dealer_day", "company_id", "dealer_id", "day"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    cartons: Mapped[float] = mapped_column(Numeric(14, 3))
    amount: Mapped[float | None] = mapped_column(Numeric(14, 2))
    source_tag: Mapped[str] = _tag()


class DealerCash(Base):
    """The company's cash book, and with `liftings` the account of each dealer (trade/dealer_accounts.py). Money between dealer and company:
    cash_in = paid, cash_out = given back, `due` = an older due (plus) or a credit (minus) without cash. A mistake gets an opposite row."""
    __tablename__ = "dealer_cash"
    __table_args__ = (Index("ix_dealer_cash_company_dealer_day", "company_id", "dealer_id", "day"),
                      UniqueConstraint("company_id", "client_key", name="uq_dealer_cash_key"), UniqueConstraint("reverses_id", name="uq_dealer_cash_reverses"))
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id"))
    cash_in: Mapped[float] = mapped_column(Numeric(14, 2), server_default="0")
    cash_out: Mapped[float] = mapped_column(Numeric(14, 2), server_default="0")
    note: Mapped[str | None] = mapped_column(Text)
    source_tag: Mapped[str] = _tag()
    kind: Mapped[str | None] = mapped_column(String(10))  # closing (a salesman's money, not the dealer's payment) | payment | opening | credit | reversal; empty: written on the cash page
    due: Mapped[float] = mapped_column(Numeric(14, 2), server_default="0")
    method: Mapped[str | None] = mapped_column(String(16))
    reference: Mapped[str | None] = mapped_column(String(64))
    allocations: Mapped[list | None] = mapped_column(JSONB)  # [{day, amount}]: the invoices this payment is for; the rest pays the oldest first
    reverses_id: Mapped[int | None] = mapped_column(ForeignKey("dealer_cash.id", ondelete="CASCADE", name="fk_dealer_cash_reverses"))
    client_key: Mapped[str | None] = mapped_column(String(64))
    at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    entered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_dealer_cash_entered_by"))


class Market(Base):
    __tablename__ = "markets"
    __table_args__ = (Index("ix_markets_company_name", "company_id", "name"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    name: Mapped[str] = mapped_column(String(200))
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="SET NULL"))
    start_point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False))
    start_radius_m: Mapped[int | None] = mapped_column(Integer)  # overrides config/erp.yaml start_radius_m
    fence = mapped_column(Geometry("POLYGON", srid=4326, spatial_index=False))
    fence_source: Mapped[str | None] = mapped_column(String(8))  # auto|upload
    work_start: Mapped[time | None] = mapped_column(Time)
    work_end: Mapped[time | None] = mapped_column(Time)
    # weekdays set by the dealer, Monday = 0: when the market is closed, and its haat (weekly bazar) days
    closed_days: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    haat_days: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    source_tag: Mapped[str] = _tag()


class Route(Base):
    __tablename__ = "routes"
    __table_args__ = (Index("ix_routes_company_market", "company_id", "market_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    source_tag: Mapped[str] = _tag()


class RouteShop(Base):
    __tablename__ = "route_shops"
    __table_args__ = (
        Index("ix_route_shops_company_route_seq", "company_id", "route_id", "seq"),
        Index("ix_route_shops_company_shop", "company_id", "shop_id"),
    )
    route_id: Mapped[int] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"), primary_key=True)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    seq: Mapped[int] = mapped_column(Integer)
    source_tag: Mapped[str] = _tag()


class SrAssignment(Base):
    __tablename__ = "sr_assignments"
    __table_args__ = (
        Index("ix_sr_assignments_company_day", "company_id", "day"),
        Index("ix_sr_assignments_company_salesman_day", "company_id", "salesman_id", "day"),
    )
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id", ondelete="CASCADE"))
    source_tag: Mapped[str] = _tag()


class SrTarget(Base):
    __tablename__ = "sr_targets"
    __table_args__ = (Index("ix_sr_targets_company_month", "company_id", "month"),)
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    month: Mapped[date] = mapped_column(Date, primary_key=True)  # first day of the month
    company_id: Mapped[uuid.UUID] = _cid()
    target_qty: Mapped[float] = mapped_column(Numeric(14, 3))
    source_tag: Mapped[str] = _tag()


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        UniqueConstraint("company_id", "order_no"),
        UniqueConstraint("company_id", "client_key", name="uq_orders_company_client_key"),
        Index("ix_orders_company_day", "company_id", "order_day"),
        Index("ix_orders_company_salesman_day", "company_id", "salesman_id", "order_day"),
        Index("ix_orders_company_dealer_delivery", "company_id", "dealer_id", "delivery_day"),
        Index("ix_orders_company_shop", "company_id", "shop_id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    order_no: Mapped[str] = mapped_column(String(32))
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id"))  # NULL: the shop ordered itself
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id"))
    route_id: Mapped[int | None] = mapped_column(ForeignKey("routes.id", ondelete="SET NULL"))
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id"))
    order_day: Mapped[date] = mapped_column(Date)
    delivery_day: Mapped[date] = mapped_column(Date)  # order day + 1 unless the dealer changes it (plan decision 13)
    status: Mapped[str] = mapped_column(String(16), server_default="placed")  # requested|placed|delivered|part_delivered|cancelled
    # SET NULL: a visits upload deletes and re-inserts visits, which must never be blocked by an order
    visit_id: Mapped[int | None] = mapped_column(ForeignKey("visits.id", ondelete="SET NULL"))
    client_key: Mapped[str | None] = mapped_column(String(80))  # shop id + the app's key: sending twice makes one order
    # who entered it and how the shop agreed (migration 0011); NULL on older and uploaded orders
    channel: Mapped[str | None] = mapped_column(String(16))  # shop_app|salesman|dealer
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_orders_created_by"))
    confirmed_how: Mapped[str | None] = mapped_column(String(16))  # app|verbal|phone; NULL: nobody recorded that the shop agreed
    rest_open: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))  # partly delivered, and the rest still comes
    source_tag: Mapped[str] = _tag()


class OrderLine(Base):
    __tablename__ = "order_lines"
    __table_args__ = (
        Index("ix_order_lines_company_product", "company_id", "product_id"),
        Index("ix_order_lines_company_order", "company_id", "order_id"),
    )
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    qty: Mapped[int] = mapped_column(Integer)  # pieces
    unit_price: Mapped[float] = mapped_column(Numeric(12, 2))
    delivered_qty: Mapped[int | None] = mapped_column(Integer)  # NULL until delivery is entered
    source_tag: Mapped[str] = _tag()


class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (Index("ix_deliveries_company_delivered_at", "company_id", "delivered_at"),)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    delivered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    amount_collected: Mapped[float | None] = mapped_column(Numeric(14, 2))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    source_tag: Mapped[str] = _tag()


class FailedPush(Base):
    __tablename__ = "failed_pushes"
    __table_args__ = (Index("ix_failed_pushes_company_day", "company_id", "day"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(Integer)  # pieces
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    visit_id: Mapped[int | None] = mapped_column(ForeignKey("visits.id", ondelete="SET NULL"))
    source_tag: Mapped[str] = _tag()


class ProductReturn(Base):
    __tablename__ = "returns"
    __table_args__ = (
        Index("ix_returns_company_day", "company_id", "day"),
        Index("ix_returns_company_product_day", "company_id", "product_id", "day"),
        Index("ix_returns_company_dealer_status", "company_id", "dealer_id", "status"),
        Index("ix_returns_company_shop", "company_id", "shop_id"),
        UniqueConstraint("company_id", "client_key", name="uq_returns_company_client_key"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(Integer)  # pieces
    reason: Mapped[str] = mapped_column(String(40))  # one of config/erp.yaml return_reasons
    note: Mapped[str | None] = mapped_column(Text)
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    entered_role: Mapped[str] = mapped_column(String(8))  # dealer|sr|shop
    # the dealer's decision (migration 0011). "closed": refused at the door, or older than this step
    status: Mapped[str] = mapped_column(String(12), server_default="closed")  # requested|approved|rejected|closed
    condition: Mapped[str | None] = mapped_column(String(8))  # good|damaged, as the dealer found it
    decision: Mapped[str | None] = mapped_column(String(8))  # credit|replace|none
    credit: Mapped[float | None] = mapped_column(Numeric(14, 2))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_returns_decided_by"))
    decision_note: Mapped[str | None] = mapped_column(String(500))
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="SET NULL", name="fk_returns_dealer"))
    client_key: Mapped[str | None] = mapped_column(String(64))
    collected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # a salesman took the goods at the shop
    collected_by: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL", name="fk_returns_collected_by"))
    handed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the dealer has them, checked or not
    source_tag: Mapped[str] = _tag()


class Attendance(Base):
    """One start-point check-in per SR per day. The point is required: location permission is mandatory on the SR page."""
    __tablename__ = "attendance"
    __table_args__ = (Index("ix_attendance_company_day", "company_id", "day"),)
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    checked_in_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # decided by the server
    method: Mapped[str] = mapped_column(String(16), server_default="phone_checkin")
    status: Mapped[str] = mapped_column(String(16))  # on_time|late
    point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False), nullable=False)
    distance_m: Mapped[float] = mapped_column(Float)
    source_tag: Mapped[str] = _tag()


class LocationPing(Base):
    __tablename__ = "location_pings"
    __table_args__ = (Index("ix_location_pings_company_salesman_ts", "company_id", "salesman_id", "ts"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # the server's receive time, never the client's
    point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False), nullable=False)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    speed_mps: Mapped[float | None] = mapped_column(Float)  # metres a second, from the phone
    heading_deg: Mapped[float | None] = mapped_column(Float)  # direction of travel, 0 = north
    source_tag: Mapped[str] = _tag()


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        Index("ix_alerts_company_day_ts", "company_id", "day", "ts"),
        Index("ix_alerts_company_kind_day_salesman", "company_id", "kind", "day", "salesman_id"),
        Index("ix_alerts_company_seen_at", "company_id", "seen_at"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    day: Mapped[date] = mapped_column(Date)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # geofence_exit|late_arrival|on_time_arrival|visit_short|visit_long|failed_push|high_wastage|work_ended
    kind: Mapped[str] = mapped_column(String(24))
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    market_id: Mapped[int | None] = mapped_column(ForeignKey("markets.id", ondelete="SET NULL"))
    route_id: Mapped[int | None] = mapped_column(ForeignKey("routes.id", ondelete="SET NULL"))
    detail: Mapped[dict] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_tag: Mapped[str] = _tag()


# ---------- The dealer's daily plan and the shops' unpaid money (migration 0010) ----------
class DealerDayPlan(Base):
    """The day is planned: by the dealer (`confirmed_by`), or by the night rule when that is empty."""
    __tablename__ = "dealer_day_plans"
    __table_args__ = (Index("ix_dealer_day_plans_company_day", "company_id", "day"),)
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    confirmed_by: Mapped[uuid.UUID | None] = _entered_by()
    early_reason: Mapped[str | None] = mapped_column(String(300))  # published before the evening hour, and why
    source_tag: Mapped[str] = _tag()


class SrDayShop(Base):
    """One shop on a salesman's list of a day. The market of the day stays in `sr_assignments`."""
    __tablename__ = "sr_day_shops"
    __table_args__ = (Index("ix_sr_day_shops_company_day", "company_id", "day"), Index("ix_sr_day_shops_shop_day", "shop_id", "day"))
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True)
    route_id: Mapped[int] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"))
    company_id: Mapped[uuid.UUID] = _cid()
    reasons: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))  # [{code, days}], as they were when planned
    source_tag: Mapped[str] = _tag()
    pos: Mapped[float | None] = mapped_column(Float)  # the order of the walk; empty on lists older than migration 0016
    moved_from: Mapped[date | None] = mapped_column(Date)  # the day this shop was missed
    missed_days: Mapped[int] = mapped_column(Integer, server_default=text("0"))  # in a row, when the stop was made
    only_jobs: Mapped[list | None] = mapped_column(JSONB)  # a follow-up stop: deliver and / or collect
    added: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))  # here only because it was moved
    added_min: Mapped[float | None] = mapped_column(Float)
    result: Mapped[str | None] = mapped_column(String(8))  # visited | missed; empty = waiting
    miss_reason: Mapped[str | None] = mapped_column(String(16))
    miss_note: Mapped[str | None] = mapped_column(Text)


class SrDayEnd(Base):
    """A salesman's day is closed: by the salesman, or by the server at the closing time. One row, so closing twice changes nothing."""
    __tablename__ = "sr_day_ends"
    __table_args__ = (Index("ix_sr_day_ends_company_day", "company_id", "day"),)
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    ended_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str] = mapped_column(String(8))  # salesman | server
    source_tag: Mapped[str] = _tag()


class MissedShop(Base):
    """A missed stop and where it went. The missed stop itself never changes; this row points back to it."""
    __tablename__ = "missed_shops"
    __table_args__ = (UniqueConstraint("salesman_id", "from_day", "shop_id", name="uq_missed_shops_stop"),
                      Index("ix_missed_shops_dealer_day", "dealer_id", "to_day"), Index("ix_missed_shops_company_day", "company_id", "from_day"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    from_day: Mapped[date] = mapped_column(Date)
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8))  # missed | followup
    only_jobs: Mapped[list | None] = mapped_column(JSONB)
    missed_days: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(8))  # moving (waits for the plan) | moved | ask | removed | undone
    problem: Mapped[str | None] = mapped_column(String(8))  # far | full | three | no_work | many | no_day
    to_day: Mapped[date | None] = mapped_column(Date)
    to_salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    forced: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))  # decided by a person or by the time limit: no more questions
    added_km: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    asked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    auto_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # nobody answered in time
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    answered_by: Mapped[uuid.UUID | None] = _entered_by()
    note: Mapped[str | None] = mapped_column(Text)
    source_tag: Mapped[str] = _tag()


class DayOff(Base):
    """A holiday of the dealer (no salesman), or the leave of one salesman."""
    __tablename__ = "days_off"
    __table_args__ = (Index("ix_days_off_company_dealer_day", "company_id", "dealer_id", "day"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    name: Mapped[str | None] = mapped_column(String(80))
    source_tag: Mapped[str] = _tag()


class DealerRouteSettings(Base):
    """The dealer's own numbers for routes and visits; what is not here comes from config/erp.yaml."""
    __tablename__ = "dealer_route_settings"
    __table_args__ = (Index("ix_dealer_route_settings_company", "company_id"),)
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    numbers: Mapped[dict] = mapped_column(JSONB)
    source_tag: Mapped[str] = _tag()


class ChangeLog(Base):
    """Approvals, refusals and route changes: who, when, before, after. Only added to."""
    __tablename__ = "change_log"
    __table_args__ = (Index("ix_change_log_company_at", "company_id", "at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    user_id: Mapped[uuid.UUID | None] = _entered_by()
    what: Mapped[str] = mapped_column(String(24))
    subject: Mapped[str | None] = mapped_column(String(200))
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)
    note: Mapped[str | None] = mapped_column(Text)
    source_tag: Mapped[str] = _tag()


class ShopLedger(Base):
    """Money between a dealer and a shop outside a delivery: a payment, an older due, or a promised payment day."""
    __tablename__ = "shop_ledger"
    __table_args__ = (Index("ix_shop_ledger_company_dealer_shop", "company_id", "dealer_id", "shop_id"),
                      UniqueConstraint("company_id", "client_key"), UniqueConstraint("reverses_id", name="uq_shop_ledger_reverses"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    paid: Mapped[float] = mapped_column(Numeric(14, 2), server_default="0")
    due_added: Mapped[float] = mapped_column(Numeric(14, 2), server_default="0")
    promised_day: Mapped[date | None] = mapped_column(Date)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the promise was replaced, or everything is paid
    note: Mapped[str | None] = mapped_column(String(500))
    client_key: Mapped[str | None] = mapped_column(String(64))  # the same key again is the same entry
    at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    method: Mapped[str | None] = mapped_column(String(16))  # cash|bkash|nagad|rocket|bank, or a credit: "return" (goods taken back), "adjust" (the dealer agreed that an entry was wrong)
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL", name="fk_shop_ledger_salesman"))  # who took it
    reverses_id: Mapped[int | None] = mapped_column(ForeignKey("shop_ledger.id", ondelete="CASCADE", name="fk_shop_ledger_reverses"))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    entered_role: Mapped[str] = mapped_column(String(16))
    reference: Mapped[str | None] = mapped_column(String(64))  # transaction number of a wallet or a bank
    source_tag: Mapped[str] = _tag()


# ---------- Deliveries, dealer stock and day closing (migration 0011). Rows are only added; a mistake gets an opposite row. ----------
class DeliveryTrip(Base):
    """One try to bring an order. `deliveries` keeps the sum of all trips of the order."""
    __tablename__ = "delivery_trips"
    __table_args__ = (Index("ix_delivery_trips_company_order", "company_id", "order_id"),
                      Index("ix_delivery_trips_company_salesman_at", "company_id", "salesman_id", "at"), UniqueConstraint("company_id", "client_key"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[str] = mapped_column(String(12))  # delivered|failed
    reason: Mapped[str | None] = mapped_column(String(500))
    lines: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))  # [{product_id, delivered, returned}]
    amount_collected: Mapped[float | None] = mapped_column(Numeric(14, 2))
    method: Mapped[str | None] = mapped_column(String(16))
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL"))  # NULL: the dealer's own delivery
    lon: Mapped[float | None] = mapped_column(Float)  # where the phone was when the delivery was saved; empty: not allowed or not found
    lat: Mapped[float | None] = mapped_column(Float)
    client_key: Mapped[str | None] = mapped_column(String(64))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    entered_role: Mapped[str] = mapped_column(String(16))
    source_tag: Mapped[str] = _tag()


class StockMove(Base):
    """Pieces that go from one place to another. A place's stock is the sum of its moves, never a stored number."""
    __tablename__ = "stock_moves"
    __table_args__ = (Index("ix_stock_moves_company_dealer_product", "company_id", "dealer_id", "product_id"),
                      Index("ix_stock_moves_company_client_key", "company_id", "client_key"),
                      CheckConstraint("qty > 0 and src <> dst", name="ck_stock_moves_real_move"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    kind: Mapped[str] = mapped_column(String(16))  # receive|count|issue|take_back|damage|lost|deliver|return
    src: Mapped[str] = mapped_column(String(8))  # company|dealer|sr|shop|damaged|lost|count
    dst: Mapped[str] = mapped_column(String(8))
    qty: Mapped[int] = mapped_column(Integer)  # pieces
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id"))  # whose stock, when src or dst is "sr"
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    return_id: Mapped[int | None] = mapped_column(ForeignKey("returns.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(String(500))
    client_key: Mapped[str | None] = mapped_column(String(64))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    entered_role: Mapped[str] = mapped_column(String(16))
    source_tag: Mapped[str] = _tag()


class SrClosing(Base):
    """The salesman hands over cash and goods; the dealer counts and accepts. At most one is open per salesman."""
    __tablename__ = "sr_closings"
    __table_args__ = (Index("ix_sr_closings_company_dealer_day", "company_id", "dealer_id", "day"),
                      Index("ix_sr_closings_open", "salesman_id", unique=True, postgresql_where=text("accepted_at is null")))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    cash_expected: Mapped[float] = mapped_column(Numeric(14, 2))
    cash_counted: Mapped[float] = mapped_column(Numeric(14, 2))
    stock: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))  # [{product_id, expected, counted}]
    note: Mapped[str | None] = mapped_column(String(500))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_by: Mapped[uuid.UUID | None] = _entered_by()
    dealer_note: Mapped[str | None] = mapped_column(String(500))
    source_tag: Mapped[str] = _tag()


# ---------- Shop owners (migration 0009). A request stays out of `shops` until approval: the engines read every row there. ----------
class ShopApplication(Base):
    __tablename__ = "shop_applications"
    __table_args__ = (Index("ix_shop_applications_company_status", "company_id", "status"),
                      Index("ix_shop_applications_company_dealer", "company_id", "dealer_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), unique=True)
    shop_id: Mapped[int | None] = mapped_column(ForeignKey("shops.id", ondelete="SET NULL"))  # set at approval
    shop_name: Mapped[str] = mapped_column(String(200))
    owner_name: Mapped[str] = mapped_column(String(200))
    phone: Mapped[str | None] = mapped_column(String(32))
    address: Mapped[str] = mapped_column(String(300))
    shop_type: Mapped[str] = mapped_column(String(64))
    point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False), nullable=False)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    location_source: Mapped[str] = mapped_column(String(8))  # gps|pin
    located_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    union_or_ward_id: Mapped[str] = mapped_column(ForeignKey("admin_units.id"))
    upazila_id: Mapped[str] = mapped_column(String(32))
    h3: Mapped[str] = mapped_column(String(16))
    market_id: Mapped[int | None] = mapped_column(ForeignKey("markets.id", ondelete="SET NULL"))
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="SET NULL"))
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL"))
    due_day: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(16), server_default="pending")  # pending|assigned|visited|approved|rejected
    photos: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))  # [{id, type}]; bytes in `blobs`
    created_at: Mapped[datetime] = _created()
    source_tag: Mapped[str] = _tag()
    claim_shop_id: Mapped[int | None] = mapped_column(ForeignKey("shops.id", ondelete="SET NULL", name="fk_shop_applications_claim"))  # the owner says: this shop is mine


class ShopVerification(Base):
    """A salesman's visit to a shop that asked to join. Only inserted, never changed."""
    __tablename__ = "shop_verifications"
    __table_args__ = (Index("ix_shop_verifications_company_application", "company_id", "application_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    application_id: Mapped[int] = mapped_column(ForeignKey("shop_applications.id", ondelete="CASCADE"))
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL"))
    visited_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False), nullable=False)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    distance_m: Mapped[float] = mapped_column(Float)
    checklist: Mapped[dict] = mapped_column(JSONB)
    note: Mapped[str | None] = mapped_column(String(500))
    photos: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    source_tag: Mapped[str] = _tag()


class ShopApplicationEvent(Base):
    __tablename__ = "shop_application_events"
    __table_args__ = (Index("ix_shop_application_events_company_application", "company_id", "application_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    application_id: Mapped[int] = mapped_column(ForeignKey("shop_applications.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    kind: Mapped[str] = mapped_column(String(16))  # submitted|resubmitted|routed|assigned|visited|revisit|approved|rejected
    actor_id: Mapped[uuid.UUID | None] = _entered_by()
    actor_role: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str | None] = mapped_column(String(500))
    detail: Mapped[dict] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    source_tag: Mapped[str] = _tag()


class OrderEvent(Base):
    __tablename__ = "order_events"
    __table_args__ = (Index("ix_order_events_company_order", "company_id", "order_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(16))  # the status the order got
    actor_id: Mapped[uuid.UUID | None] = _entered_by()
    actor_role: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str | None] = mapped_column(String(500))
    detail: Mapped[dict] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    source_tag: Mapped[str] = _tag()


# ---------- Prices, receipts, messages, photos (migration 0013) ----------
class ProductPrice(Base):
    """A trade price that counts from a day. `products.ptr` is the price of today; `old_ptr` is what it was before this change."""
    __tablename__ = "product_prices"
    __table_args__ = (UniqueConstraint("product_id", "from_day"), Index("ix_product_prices_company_product", "company_id", "product_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    from_day: Mapped[date] = mapped_column(Date)
    ptr: Mapped[float] = mapped_column(Numeric(12, 2))
    old_ptr: Mapped[float | None] = mapped_column(Numeric(12, 2))
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    source_tag: Mapped[str] = _tag()


class LiftingReceipt(Base):
    """What a dealer found when the company's goods of a day arrived."""
    __tablename__ = "lifting_receipts"
    __table_args__ = (UniqueConstraint("dealer_id", "day"), Index("ix_lifting_receipts_company_day", "company_id", "day"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)  # the day of the lifting
    lines: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))  # [{product_id, sent, got}] in pieces
    note: Mapped[str | None] = mapped_column(String(500))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_by: Mapped[uuid.UUID | None] = _entered_by()
    source_tag: Mapped[str] = _tag()


class ReceiptPart(Base):
    """A part of the company's goods of a day that arrived before the rest. LiftingReceipt closes the day with the sums."""
    __tablename__ = "receipt_parts"
    __table_args__ = (UniqueConstraint("dealer_id", "client_key", name="uq_receipt_parts_key"), Index("ix_receipt_parts_company_dealer_day", "company_id", "dealer_id", "day"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)  # the day of the lifting
    lines: Mapped[list] = mapped_column(JSONB)  # [{product_id, got, damaged}] in pieces
    note: Mapped[str | None] = mapped_column(String(500))
    client_key: Mapped[str] = mapped_column(String(64))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_by: Mapped[uuid.UUID | None] = _entered_by()
    source_tag: Mapped[str] = _tag()


class CompanyOrder(Base):
    """A dealer's order to the company. Sending it writes liftings of `sent_day`; the dealer then counts them (LiftingReceipt)."""
    __tablename__ = "company_orders"
    __table_args__ = (UniqueConstraint("dealer_id", "client_key", name="uq_company_orders_key"), Index("ix_company_orders_company_dealer", "company_id", "dealer_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(12))  # asked | approved | rejected | sent | cancelled
    lines: Mapped[list] = mapped_column(JSONB)  # [{product_id, cartons, price, approved}], the price of one carton on the day of the order
    note: Mapped[str | None] = mapped_column(String(500))
    client_key: Mapped[str] = mapped_column(String(64))
    asked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    asked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_company_orders_asked_by"))
    answer: Mapped[str | None] = mapped_column(String(500))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_company_orders_decided_by"))
    challan_no: Mapped[str | None] = mapped_column(String(32))
    sent_day: Mapped[date | None] = mapped_column(Date)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_company_orders_sent_by"))
    expected_day: Mapped[date | None] = mapped_column(Date)  # when the company means to deliver
    source_tag: Mapped[str] = _tag()


class Handover(Base):
    """Goods the dealer gave a salesman in the morning, with the salesman's count. The evening is SrClosing."""
    __tablename__ = "handovers"
    __table_args__ = (UniqueConstraint("dealer_id", "client_key", name="uq_handovers_key"), Index("ix_handovers_company_dealer_day", "company_id", "dealer_id", "day"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    lines: Mapped[list] = mapped_column(JSONB)  # [{product_id, qty, counted}], counted is null until the salesman counted
    client_key: Mapped[str] = mapped_column(String(64))
    given_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    given_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_handovers_given_by"))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(500))  # why the count differs
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    settled_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_handovers_settled_by"))
    extra: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))  # goods to sell, beyond the orders of the day
    source_tag: Mapped[str] = _tag()


class ShopMessage(Base):
    """A shop says that it paid, or that an entry of its account is wrong. Only the dealer's answer changes the ledger."""
    __tablename__ = "shop_messages"
    __table_args__ = (UniqueConstraint("company_id", "client_key"), Index("ix_shop_messages_company_dealer", "company_id", "dealer_id", "status"),
                      Index("ix_shop_messages_open_dispute", "shop_id", "entry_kind", "entry_id", unique=True,
                            postgresql_where=text("kind = 'dispute' and status = 'open'")))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8))  # payment|dispute
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    amount: Mapped[float | None] = mapped_column(Numeric(14, 2))
    method: Mapped[str | None] = mapped_column(String(16))
    reference: Mapped[str | None] = mapped_column(String(64))  # transaction number of bKash, Nagad, Rocket or the bank
    entry_kind: Mapped[str | None] = mapped_column(String(8))  # order|ledger
    entry_id: Mapped[int | None] = mapped_column(BigInteger)
    note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(8))  # open|accepted|refused
    answer: Mapped[str | None] = mapped_column(String(500))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    answered_by: Mapped[uuid.UUID | None] = _entered_by()
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    client_key: Mapped[str | None] = mapped_column(String(64))
    source_tag: Mapped[str] = _tag()


class RecordPhoto(Base):
    """Proof of a delivery or of returned goods. The picture itself is in `blobs`."""
    __tablename__ = "record_photos"
    __table_args__ = (Index("ix_record_photos_company_order", "company_id", "order_id"), Index("ix_record_photos_company_return", "company_id", "return_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    return_id: Mapped[int | None] = mapped_column(ForeignKey("returns.id", ondelete="CASCADE"))
    receipt_id: Mapped[int | None] = mapped_column(ForeignKey("lifting_receipts.id", ondelete="CASCADE", name="fk_record_photos_receipt_id"))  # damaged goods from the company
    emergency_id: Mapped[int | None] = mapped_column(ForeignKey("emergencies.id", ondelete="CASCADE", name="fk_record_photos_emergency_id"))
    type: Mapped[str] = mapped_column(String(32))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    entered_by: Mapped[uuid.UUID | None] = _entered_by()
    source_tag: Mapped[str] = _tag()


class PushDevice(Base):
    """A phone that gets news while the app is closed. `pushed_at` is the time of the newest news sent to it."""
    __tablename__ = "push_devices"
    __table_args__ = (Index("ix_push_devices_company_user", "company_id", "user_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token: Mapped[str] = mapped_column(String(512), unique=True)  # Firebase's address of the app on this phone
    lang: Mapped[str] = mapped_column(String(2))
    pushed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    source_tag: Mapped[str] = _tag()


class SrPhone(Base):
    """What a salesman's phone last told. No contact does not mean that the phone is off: only `seen_at` is known."""
    __tablename__ = "sr_phones"
    __table_args__ = (Index("ix_sr_phones_company", "company_id"),)
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    waiting: Mapped[int | None] = mapped_column(Integer)  # work kept on the phone at that time; empty: never told
    refused: Mapped[int | None] = mapped_column(Integer)
    source_tag: Mapped[str] = _tag()


class LocationView(Base):
    """Who opened the positions of a salesman, at most one row an hour for the same person and day."""
    __tablename__ = "location_views"
    __table_args__ = (Index("ix_location_views_company_salesman_at", "company_id", "salesman_id", "at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    user_id: Mapped[uuid.UUID | None] = _entered_by()
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    source_tag: Mapped[str] = _tag()


# ---------- Dealer areas, holidays, emergencies (migration 0019) ----------
class DealerTerritory(Base):
    """The company gives a dealer a market, an upazila, a district or a drawn area from a day on. Rows are never changed except for `to_day`,
    so they are the history. `markets.dealer_id` follows them (trade/territory.py). No dealer: nobody serves it from that day."""
    __tablename__ = "dealer_territories"
    __table_args__ = (Index("ix_dealer_territories_company_day", "company_id", "from_day"), Index("ix_dealer_territories_dealer", "dealer_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8))  # market | area | upazila | district
    market_id: Mapped[int | None] = mapped_column(ForeignKey("markets.id", ondelete="CASCADE"))
    unit_id: Mapped[str | None] = mapped_column(ForeignKey("admin_units.id"))
    boundary = mapped_column(Geometry("POLYGON", srid=4326, spatial_index=False))
    name: Mapped[str] = mapped_column(String(200))
    from_day: Mapped[date] = mapped_column(Date)
    to_day: Mapped[date | None] = mapped_column(Date)
    origin: Mapped[str] = mapped_column(String(10))  # existing (from before this table) | suggested | manual
    reason: Mapped[str | None] = mapped_column(String(500))
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    published_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_dealer_territories_by"))
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # empty: the day has not come
    source_tag: Mapped[str] = _tag()


class Holiday(Base):
    """A holiday the company set: one day, or a weekday from a day on. Without dealers and areas it counts for everybody."""
    __tablename__ = "holidays"
    __table_args__ = (Index("ix_holidays_company", "company_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    name: Mapped[str] = mapped_column(String(80))
    day: Mapped[date | None] = mapped_column(Date)
    weekday: Mapped[int | None] = mapped_column(Integer)  # Monday = 0
    from_day: Mapped[date | None] = mapped_column(Date)  # a weekly holiday counts between these days
    to_day: Mapped[date | None] = mapped_column(Date)
    dealers: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))  # dealer ids
    areas: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))  # ids of districts and upazilas
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_tag: Mapped[str] = _tag()


class Emergency(Base):
    """A salesman cannot go on, or not easily. Place, time, words and pictures support the report; none of them proves it."""
    __tablename__ = "emergencies"
    __table_args__ = (UniqueConstraint("salesman_id", "client_key", name="uq_emergencies_key"), Index("ix_emergencies_company_day", "company_id", "day"),
                      Index("ix_emergencies_dealer", "dealer_id", "day"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    market_id: Mapped[int | None] = mapped_column(ForeignKey("markets.id", ondelete="SET NULL"))
    day: Mapped[date] = mapped_column(Date)
    type: Mapped[str] = mapped_column(String(16))
    note: Mapped[str | None] = mapped_column(String(500))
    point = mapped_column(Geometry("POINT", srid=4326, spatial_index=False))  # empty: the phone gave no position
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    mocked: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # when it happened; received_at is later when there was no internet
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    can_continue: Mapped[bool | None] = mapped_column(Boolean)
    needs: Mapped[str] = mapped_column(String(8))  # none | help | vehicle
    status: Mapped[str] = mapped_column(String(20))  # reported | dealer_notified | under_review | assistance_arranged | route_reassigned | resolved
    affected: Mapped[list] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))  # ids of the shops that were still to visit
    client_key: Mapped[str] = mapped_column(String(64))
    first_action_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the dealer's first answer
    interrupted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_status: Mapped[str | None] = mapped_column(String(12))  # resumed | not_resumed, when the day was closed
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolution: Mapped[str | None] = mapped_column(String(500))
    source_tag: Mapped[str] = _tag()


class EmergencyEvent(Base):
    """Every step of an emergency: who, when, what and why. Only added to."""
    __tablename__ = "emergency_events"
    __table_args__ = (Index("ix_emergency_events_company_emergency", "company_id", "emergency_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    emergency_id: Mapped[int] = mapped_column(ForeignKey("emergencies.id", ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_emergency_events_user"))
    role: Mapped[str] = mapped_column(String(16))
    action: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20))  # after this step
    note: Mapped[str | None] = mapped_column(String(500))
    detail: Mapped[dict] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    source_tag: Mapped[str] = _tag()


class EmergencyTransfer(Base):
    """Goods and cash from the stopped salesman to another one. Nothing moves in the books before the receiver counted and agreed."""
    __tablename__ = "emergency_transfers"
    __table_args__ = (UniqueConstraint("dealer_id", "client_key", name="uq_emergency_transfers_key"), Index("ix_emergency_transfers_company", "company_id", "emergency_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    emergency_id: Mapped[int] = mapped_column(ForeignKey("emergencies.id", ondelete="CASCADE"))
    dealer_id: Mapped[int] = mapped_column(ForeignKey("dealers.id", ondelete="CASCADE"))
    from_salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    to_salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    lines: Mapped[list] = mapped_column(JSONB)  # [{product_id, qty}]
    cash: Mapped[float] = mapped_column(Numeric(14, 2), server_default="0")
    status: Mapped[str] = mapped_column(String(10))  # asked | confirmed | refused
    client_key: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_emergency_transfers_created_by"))
    created_role: Mapped[str] = mapped_column(String(16))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    answered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_emergency_transfers_answered_by"))
    note: Mapped[str | None] = mapped_column(String(500))
    source_tag: Mapped[str] = _tag()


# ---------- Data collection (migration 0022, app/collect/). Nobody types these rows. ----------
class Promotion(Base):
    """A campaign the company ran. It is a record for the analyses: the price of an order still comes from the price list."""
    __tablename__ = "promotions"
    __table_args__ = (Index("ix_promotions_company_days", "company_id", "from_day", "to_day"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(12))  # discount | bundle | gift | display | other
    discount_pct: Mapped[float | None] = mapped_column(Numeric(5, 2))
    price: Mapped[float | None] = mapped_column(Numeric(12, 2))  # the promotional selling price
    offer: Mapped[str | None] = mapped_column(String(300))  # for example "buy 10, get 1"
    products: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))  # product ids; empty: all
    from_day: Mapped[date] = mapped_column(Date)
    to_day: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = _created()
    created_by: Mapped[uuid.UUID | None] = _entered_by()
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # written by mistake
    source_tag: Mapped[str] = _tag()


class OrderSnapshot(Base):
    """The shop, the dealer and the way of an order, as they were when it was placed. Written once, in the transaction of the order."""
    __tablename__ = "order_snapshots"
    __table_args__ = (Index("ix_order_snapshots_company_day", "company_id", "order_day"), Index("ix_order_snapshots_company_shop", "company_id", "shop_id"),
                      Index("ix_order_snapshots_company_dealer", "company_id", "dealer_id"), Index("ix_order_snapshots_company_salesman", "company_id", "salesman_id"),
                      Index("ix_order_snapshots_company_upazila", "company_id", "upazila_id"))
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    placed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # empty: only the day is known
    order_day: Mapped[date] = mapped_column(Date)
    delivery_day: Mapped[date] = mapped_column(Date)  # as it was agreed first
    channel: Mapped[str | None] = mapped_column(String(16))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id"))
    shop_name: Mapped[str | None] = mapped_column(String(200))
    shop_type: Mapped[str | None] = mapped_column(String(64))
    shop_tier: Mapped[str | None] = mapped_column(String(2))
    shop_open: Mapped[bool] = mapped_column(Boolean)
    lon: Mapped[float | None] = mapped_column(Float)
    lat: Mapped[float | None] = mapped_column(Float)
    gps_guessed: Mapped[bool] = mapped_column(Boolean)  # the middle of the area, not a measured place
    union_id: Mapped[str] = mapped_column(String(32))  # admin_units.id of the union or ward
    upazila_id: Mapped[str] = mapped_column(String(32))  # also the weather place
    h3: Mapped[str | None] = mapped_column(String(16))
    locality: Mapped[str | None] = mapped_column(String(160))
    dealer_id: Mapped[int | None] = mapped_column(ForeignKey("dealers.id", ondelete="SET NULL"))
    dealer_km: Mapped[float | None] = mapped_column(Float)  # straight line
    salesman_id: Mapped[int | None] = mapped_column(ForeignKey("salesmen.id", ondelete="SET NULL"))
    route_id: Mapped[int | None] = mapped_column(ForeignKey("routes.id", ondelete="SET NULL"))
    order_lon: Mapped[float | None] = mapped_column(Float)  # where the salesman stood
    order_lat: Mapped[float | None] = mapped_column(Float)
    late: Mapped[bool] = mapped_column(Boolean)  # made afterwards, from the records of a later day
    source_tag: Mapped[str] = _tag()


class OrderLineSnapshot(Base):
    """A product of an order as it was ordered. `order_lines.qty` becomes what the dealer accepted; this row never changes, except that the
    worker adds the stock of that moment, read from the stock moves before the order, and that a campaign written down later is linked."""
    __tablename__ = "order_line_snapshots"
    __table_args__ = (Index("ix_order_line_snapshots_company_product", "company_id", "product_id"),)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    qty: Mapped[int] = mapped_column(Integer)  # pieces the shop asked for
    unit_price: Mapped[float | None] = mapped_column(Numeric(12, 2))  # empty: the line was removed before this table existed
    list_price: Mapped[float | None] = mapped_column(Numeric(12, 2))  # PTR of the day
    mrp: Mapped[float | None] = mapped_column(Numeric(12, 2))
    sku: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(200))
    brand: Mapped[str | None] = mapped_column(String(64))
    category: Mapped[str | None] = mapped_column(String(64))
    subcategory: Mapped[str | None] = mapped_column(String(64))
    pack_type: Mapped[str | None] = mapped_column(String(16))
    case_size: Mapped[int | None] = mapped_column(Integer)
    on_sale: Mapped[bool] = mapped_column(Boolean)
    launched_on: Mapped[date | None] = mapped_column(Date)
    promotion_id: Mapped[int | None] = mapped_column(ForeignKey("promotions.id", ondelete="SET NULL"))
    dealer_stock: Mapped[int | None] = mapped_column(Integer)  # pieces in the store just before; empty: the dealer keeps no stock here
    salesmen_stock: Mapped[int | None] = mapped_column(Integer)
    company_cartons: Mapped[float | None] = mapped_column(Numeric(14, 3))  # at the start of the day; empty: no factory records
    source_tag: Mapped[str] = _tag()


class DataEvent(Base):
    """Outbox: written together with the change it is about, worked off later (app/collect/worker.py). The key makes a repeat harmless."""
    __tablename__ = "data_events"
    __table_args__ = (UniqueConstraint("company_id", "key", name="uq_data_events_key"), Index("ix_data_events_status_next", "status", "next_at"),
                      Index("ix_data_events_company_status", "company_id", "status"), Index("ix_data_events_order", "order_id"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    key: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(16))  # the status the order got, late, or return
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(8), server_default="waiting")  # waiting | done | failed
    tries: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    next_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    repeats: Mapped[int] = mapped_column(Integer, server_default=text("0"))  # the same event arrived again and changed nothing
    steps: Mapped[dict] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))  # {step: true | false}; false: the information is missing
    error: Mapped[str | None] = mapped_column(Text)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_tag: Mapped[str] = _tag()


class ShopProductDaily(Base):
    """What a shop did with a product on a day; each quantity stands on the day it happened. Worked out again from the books after each event."""
    __tablename__ = "shop_product_daily"
    __table_args__ = (Index("ix_shop_product_daily_company_day", "company_id", "day"), Index("ix_shop_product_daily_company_product_day", "company_id", "product_id", "day"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    orders: Mapped[int] = mapped_column(Integer)
    ordered_qty: Mapped[int] = mapped_column(Integer)
    ordered_value: Mapped[float] = mapped_column(Numeric(14, 2))
    list_value: Mapped[float] = mapped_column(Numeric(14, 2))  # the same pieces at the price of the list; the difference is the discount
    cancelled_qty: Mapped[int] = mapped_column(Integer)
    refused_qty: Mapped[int] = mapped_column(Integer)  # not taken at the door
    delivered_qty: Mapped[int] = mapped_column(Integer)
    delivered_value: Mapped[float] = mapped_column(Numeric(14, 2))
    returned_qty: Mapped[int] = mapped_column(Integer)  # given back after the delivery, approved by the dealer
    source_tag: Mapped[str] = _tag()


class MasterHistory(Base):
    """What a product, a shop or a dealer looked like from a moment on. The worker adds a row when something differs from the newest one."""
    __tablename__ = "master_history"
    __table_args__ = (Index("ix_master_history_company_ref", "company_id", "kind", "ref_id", "from_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = _cid()
    kind: Mapped[str] = mapped_column(String(8))  # product | shop | dealer
    ref_id: Mapped[int] = mapped_column(BigInteger)
    from_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    facts: Mapped[dict] = mapped_column(JSONB)
    source_tag: Mapped[str] = _tag()
