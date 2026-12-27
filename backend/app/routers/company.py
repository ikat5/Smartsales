"""Company profile and "delete all my data"."""
import json
import shutil
from datetime import datetime, timedelta, timezone
from uuid import UUID
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app import blobs, uploads
from app.clock import DHAKA, now, today
from app.config import DERIVED_DIR
from app.db import get_engine
from app.models import Base
from app.security import CompanyCtx, company, writable_company
from app.shop_sales import shop_sales
from app.trade import delivered_sales

router = APIRouter(prefix="/company", tags=["company"])

DISTRIBUTION_OPTIONS = ("direct", "rented_warehouse", "own_warehouse", "shared_warehouse", "full_3pl",
                        "hub_cross_dock", "local_distributor")  # the 7 options of section 6.3
# Company-owned tables, children first. Users and the company row stay so the company can keep working.
_BASE_TABLES = ("visits", "stock_weekly", "sales_weekly", "salesmen", "shops", "products", "data_quality_reports",
                "uploads", "jobs", "engine_runs", "vendor_quotes", "cost_items")
# ERP tables (migration 0006 onward) come first, in reverse foreign-key order: they point at the shops, salesmen and
# products below. Derived from the models, so a table a lane adds is deleted too.
ERP_TABLES = tuple(t.name for t in reversed(Base.metadata.sorted_tables)
                   if "company_id" in t.c and t.name not in _BASE_TABLES + ("users",))
COMPANY_TABLES = ERP_TABLES + _BASE_TABLES


class Profile(BaseModel):
    model_config = ConfigDict(extra="ignore")
    factory_city: Literal["Dhaka", "Gazipur", "Narayanganj", "Chattogram", "Sylhet"] | None = None
    monthly_budget_bdt: float | None = Field(None, ge=0)
    capex_budget_bdt: float | None = Field(None, ge=0)
    financing_option: Literal["own_cash", "sme_loan", "bb_refinance"] | None = None
    current_distribution: Literal[DISTRIBUTION_OPTIONS] | None = None
    current_salesmen: int | None = Field(None, ge=0)


class CompanyOut(BaseModel):
    id: str
    slug: str
    name: str
    profile: Profile
    has_sales: bool  # without sales only the forecast and hotspots have results
    source_tag: str  # simulated for the demo company, real for profiles a company entered


def _read(cid) -> CompanyOut:
    with get_engine().connect() as c:
        r = c.execute(text("""select id, slug, name, profile, exists(select 1 from sales_weekly where company_id = :id) has_sales
                              from companies where id = :id"""), {"id": cid}).first()
        has_sales = r.has_sales or delivered_sales.enough(c, cid, today(now()))
    return CompanyOut(id=str(r.id), slug=r.slug, name=r.name, profile=Profile.model_validate(r.profile or {}),
                      has_sales=has_sales,
                      source_tag="simulated" if (r.profile or {}).get("simulated") else "real")


@router.get("", response_model=CompanyOut)
def get_company(c: CompanyCtx = Depends(company)):
    return _read(c.id)


@router.put("/profile", response_model=CompanyOut)
def update_profile(body: Profile, c: CompanyCtx = Depends(writable_company)):
    with get_engine().begin() as conn:  # merge, so keys this form does not own (e.g. `simulated`) survive
        conn.execute(text("update companies set profile = coalesce(profile, '{}'::jsonb) || cast(:p as jsonb) "
                          "where id = :id"), {"p": json.dumps(body.model_dump()), "id": c.id})
    return _read(c.id)


def delete_company_data(cid) -> dict:
    """Delete every row a company owns, its uploaded files and its profile. Users and the company stay."""
    deleted = {}
    with get_engine().begin() as conn:
        for t in COMPANY_TABLES:
            deleted[t] = conn.execute(text(f"delete from {t} where company_id = :id"), {"id": cid}).rowcount
        # the admin's update interval is a platform setting, not company data: it survives
        conn.execute(text("update companies set profile = jsonb_strip_nulls(jsonb_build_object("
                          "'update_interval_days', profile->'update_interval_days')) where id = :id"), {"id": cid})
    shutil.rmtree(uploads.UPLOAD_DIR / str(cid), ignore_errors=True)
    shutil.rmtree(DERIVED_DIR / "engine_cache" / str(cid), ignore_errors=True)  # cached engine inputs and results
    blobs.delete(f"results/{cid}")
    blobs.delete(f"uploads/{cid}")
    blobs.delete(f"shopfiles/{cid}")
    return deleted


@router.delete("/data")
def delete_all_data(c: CompanyCtx = Depends(writable_company)):
    """Delete every row this company owns, its uploaded files and its profile. Users and the company stay."""
    return {"deleted": delete_company_data(c.id)}


DEFAULT_UPDATE_DAYS = 0  # no limit
# load order: master data before the rows that point at it
UPDATE_ORDER = ("shops", "products", "salesmen", "sales", "stock", "visits")
UPDATE_ORDER += tuple(k for k in uploads.TEMPLATES if k not in UPDATE_ORDER)  # kinds the lanes registered


def update_window(profile: dict, last_load: datetime | None = None) -> dict:
    """The company may load new data at any time (0 days, the default), or once every `update_interval_days` if the
    admin sets a limit, counted in Bangladesh calendar days from its last data load: an update sent here or a file loaded on the Data page. With
    1 day, the next update opens at midnight, whatever the time of the last one. An admin reopen wins."""
    days = int(profile.get("update_interval_days") or DEFAULT_UPDATE_DAYS)
    times = [datetime.fromisoformat(profile["last_update_at"])] if profile.get("last_update_at") else []
    times += [last_load] if last_load else []
    last = max(times) if times else None
    reopened = profile.get("reopened_at")
    if last and reopened and datetime.fromisoformat(reopened) >= last:
        last = None
    now = datetime.now(timezone.utc)
    nxt = None
    if last and days:
        day = last.astimezone(DHAKA).replace(hour=0, minute=0, second=0, microsecond=0)
        nxt = (day + timedelta(days=days)).astimezone(timezone.utc)
    left = max(0.0, (nxt - now).total_seconds()) if nxt else 0.0
    return {"interval_days": days, "last_update_at": last.isoformat() if last else None,
            "next_update_at": nxt.isoformat() if nxt else None, "open": left == 0,
            "seconds_left": round(left)}


def last_load(conn, cid) -> datetime | None:
    """When this company last loaded data (any kind), or None."""
    return conn.execute(text("select max(created_at) from uploads where company_id = :id "
                             "and status in ('queued', 'loaded')"), {"id": cid}).scalar()


def window_of(conn, cid, lock: bool = False) -> dict:
    p = conn.execute(text("select profile from companies where id = :id" + (" for update" if lock else "")),
                     {"id": cid}).scalar() or {}
    return update_window(p, last_load(conn, cid))


@router.get("/sales-history")
def sales_history(c: CompanyCtx = Depends(company)):
    """Stored sales weeks, the next week to add, and when the next data update is allowed."""
    with get_engine().connect() as conn:
        r = conn.execute(text("""select min(week_start) first_week, max(week_start) last_week,
            count(distinct week_start) weeks, count(*) rows from sales_weekly where company_id = :cid"""),
                         {"cid": c.id}).mappings().one()
        last_day = conn.execute(text("select max(day) from sales_daily where company_id = :cid"), {"cid": c.id}).scalar()
        window = window_of(conn, c.id)
    if r["last_week"] is None:
        return {"first_week": None, "last_week": None, "weeks": 0, "rows": 0, "next_week": None, "ready_from": None,
                "open_week_last_day": None, "window": window}
    nxt = r["last_week"] + timedelta(days=7)
    unfinished = last_day is not None and r["weeks"] > 1 and r["last_week"] <= last_day < nxt - timedelta(days=1)
    if unfinished:  # the same rule as engines.data.drop_unfinished_week: the forecast starts with this week
        nxt = r["last_week"]
    return {"first_week": r["first_week"].isoformat(), "last_week": r["last_week"].isoformat(), "weeks": r["weeks"],
            "rows": r["rows"], "next_week": nxt.isoformat(), "ready_from": (nxt + timedelta(days=7)).isoformat(),
            "open_week_last_day": last_day.isoformat() if unfinished else None, "window": window}


@router.get("/shop-sales")
def shop_sales_per_day(days: int = Query(60, ge=1, le=366), c: CompanyCtx = Depends(company)):
    """Uploaded shop sales of the last `days` days that have sales, and the latest recorded day or week."""
    with get_engine().connect() as conn:
        return shop_sales(conn, c.id, days)


class UpdateIn(BaseModel):
    upload_ids: list[UUID] = Field(min_length=1, max_length=len(UPDATE_ORDER))


@router.post("/weekly-update", status_code=202)
def weekly_update(body: UpdateIn, c: CompanyCtx = Depends(writable_company)):
    """Load a set of checked files (any kinds, one per kind) as this period's update. Allowed once per window."""
    from app.routers.uploads import confirm
    with get_engine().begin() as conn:
        w = window_of(conn, c.id, lock=True)
        if not w["open"]:
            raise HTTPException(409, f"Your next update is allowed from {w['next_update_at']} "
                                     f"({'one update a day' if w['interval_days'] == 1 else f"one update every {w['interval_days']} days"}).")
        ups = conn.execute(text("select id, kind, status from uploads where company_id = :cid and id = any(:ids)"),
                           {"cid": c.id, "ids": body.upload_ids}).mappings().all()
        if len(ups) != len(set(body.upload_ids)):
            raise HTTPException(404, "Upload not found.")
        kinds = [u["kind"] for u in ups]
        if len(set(kinds)) != len(kinds):
            raise HTTPException(422, "Send at most one file of each kind.")
        if bad := [u["kind"] for u in ups if u["status"] != "validated"]:
            raise HTTPException(409, f"These files are not checked and valid: {', '.join(bad)}.")
        conn.execute(text("update companies set profile = coalesce(profile, '{}'::jsonb) || "
                          "jsonb_build_object('last_update_at', cast(:t as text)) where id = :id"),
                     {"t": datetime.now(timezone.utc).isoformat(), "id": c.id})
    # one transaction per file, so jobs get increasing created_at and the worker loads them in this order
    jobs = [confirm(u["id"], c)["job_id"] for u in sorted(ups, key=lambda u: UPDATE_ORDER.index(u["kind"]))]
    with get_engine().connect() as conn:
        return {"job_ids": jobs, "window": window_of(conn, c.id)}
