"""Company profile and "delete all my data"."""
import json
import shutil
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app import uploads
from app.config import DERIVED_DIR
from app.db import get_engine
from app.security import CompanyCtx, company, writable_company

router = APIRouter(prefix="/company", tags=["company"])

DISTRIBUTION_OPTIONS = ("direct", "rented_warehouse", "own_warehouse", "shared_warehouse", "full_3pl",
                        "hub_cross_dock", "local_distributor")  # the 7 options of section 6.3
# Company-owned tables, children first. Users and the company row stay so the company can keep working.
COMPANY_TABLES = ("visits", "stock_weekly", "sales_weekly", "salesmen", "shops", "products", "data_quality_reports",
                  "uploads", "jobs", "engine_runs", "vendor_quotes", "cost_items")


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
    source_tag: str  # simulated for the demo company, real for profiles a company entered


def _read(cid) -> CompanyOut:
    with get_engine().connect() as c:
        r = c.execute(text("select id, slug, name, profile from companies where id = :id"), {"id": cid}).first()
    return CompanyOut(id=str(r.id), slug=r.slug, name=r.name, profile=Profile.model_validate(r.profile or {}),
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
        conn.execute(text("update companies set profile = '{}'::jsonb where id = :id"), {"id": cid})
    shutil.rmtree(uploads.UPLOAD_DIR / str(cid), ignore_errors=True)
    shutil.rmtree(DERIVED_DIR / "engine_cache" / str(cid), ignore_errors=True)  # cached engine inputs and results
    return deleted


@router.delete("/data")
def delete_all_data(c: CompanyCtx = Depends(writable_company)):
    """Delete every row this company owns, its uploaded files and its profile. Users and the company stay."""
    return {"deleted": delete_company_data(c.id)}


@router.get("/sales-history")
def sales_history(c: CompanyCtx = Depends(company)):
    """Stored sales weeks, and the next week to add (weekly top-up: one week of sales every 7 days)."""
    with get_engine().connect() as conn:
        r = conn.execute(text("""select min(week_start) first_week, max(week_start) last_week,
            count(distinct week_start) weeks, count(*) rows from sales_weekly where company_id = :cid"""),
                         {"cid": c.id}).mappings().one()
    if r["last_week"] is None:
        return {"first_week": None, "last_week": None, "weeks": 0, "rows": 0, "next_week": None, "ready_from": None}
    nxt = r["last_week"] + timedelta(days=7)
    return {"first_week": r["first_week"].isoformat(), "last_week": r["last_week"].isoformat(), "weeks": r["weeks"],
            "rows": r["rows"], "next_week": nxt.isoformat(), "ready_from": (nxt + timedelta(days=7)).isoformat()}
