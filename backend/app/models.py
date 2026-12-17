"""Core schema (master prompt section 5). SRID 4326, GiST on geometries, company-first composite indexes.

Company-owned tables carry `company_id`. Public reference rows (e.g. the Mendeley shop universe,
seed cost items) use company_id NULL; queries must filter `company_id IS NULL OR company_id = :cid`.
"""
import uuid
from datetime import date, datetime

from geoalchemy2 import Geometry
from sqlalchemy import (
    BigInteger, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, Numeric, String, Text,
    UniqueConstraint, func,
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
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20))  # admin|company_user
    created_at: Mapped[datetime] = _created()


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


class Shop(Base):
    __tablename__ = "shops"
    __table_args__ = (
        UniqueConstraint("company_id", "source", "ext_id", postgresql_nulls_not_distinct=True),
        Index("ix_shops_company_unit", "company_id", "union_or_ward_id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    source: Mapped[str] = mapped_column(String(32))  # mendeley|upload|simulator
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


class Salesman(Base):
    __tablename__ = "salesmen"
    __table_args__ = (UniqueConstraint("company_id", "ext_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    ext_id: Mapped[str] = mapped_column(String(64))
    name: Mapped[str | None] = mapped_column(String(200))
    base_union_or_ward_id: Mapped[str | None] = mapped_column(ForeignKey("admin_units.id"))
    attrs: Mapped[dict] = mapped_column(JSONB, default=dict)
    source_tag: Mapped[str] = _tag()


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
    __table_args__ = (Index("ix_visits_company_salesman_ts", "company_id", "salesman_id", "visit_ts"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    salesman_id: Mapped[int] = mapped_column(ForeignKey("salesmen.id", ondelete="CASCADE"))
    shop_id: Mapped[int] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    visit_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    productive: Mapped[bool | None] = mapped_column(Boolean)
    lines: Mapped[int | None] = mapped_column(Integer)
    source_tag: Mapped[str] = _tag()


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
