"""Costs, vendors and vendor quotes; admin-only cost editing and company accounts.

A company sees platform seed costs (company_id NULL) overlaid by its own overrides. Only admins change costs.
A vendor quote replaces the cost value and sets its tag to `real` (section 4.4).
"""
from datetime import date
from uuid import UUID

import yaml
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.config import CONFIG_DIR, get_settings
from app.db import get_engine
from app.security import Principal, create_user, require_admin, scope
from etl.costs import validate as validate_cost

router = APIRouter(tags=["costs"])
admin = APIRouter(prefix="/admin", tags=["admin"])
COST_COLS = "key, value, value_min, value_max, unit, source, as_of, tag, notes"


def _costs(conn, cid: UUID | None) -> list[dict]:
    rows = conn.execute(text(f"""select distinct on (key) {COST_COLS}, company_id is not null as company_override
                                 from cost_items where company_id is null or company_id = :cid
                                 order by key, company_id nulls last"""), {"cid": cid}).mappings().all()
    return [dict(r) for r in rows]


@router.get("/costs")
def list_costs(cid: UUID | None = Depends(scope)):
    with get_engine().connect() as conn:
        items = _costs(conn, cid)
    return {"items": items, "quote_needed": [i["key"] for i in items if i["tag"] == "quote_needed"]}


@router.get("/vendors")
def list_vendors(cid: UUID | None = Depends(scope)):
    cfg = yaml.safe_load((CONFIG_DIR / "vendors.yaml").read_text(encoding="utf-8"))
    with get_engine().connect() as conn:
        quoted = dict(conn.execute(text("""select vendor, max(quoted_on) from vendor_quotes
                                           where company_id is null or company_id = :cid group by vendor"""),
                                   {"cid": cid}).all())
    return {"meta": cfg["_meta"], "vendors": [{**v, "last_quote": quoted.get(v["name"])} for v in cfg["vendors"]]}


@router.get("/vendor-quotes")
def list_quotes(cid: UUID | None = Depends(scope)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select id, company_id, vendor, cost_key, value, unit, quoted_on, notes, created_at
                                    from vendor_quotes where company_id is null or company_id = :cid
                                    order by created_at desc"""), {"cid": cid}).mappings().all()
    return [{**r, "company_id": str(r["company_id"]) if r["company_id"] else None, "tag": "real"} for r in rows]


# ---------- Admin ----------
class CostEdit(BaseModel):
    value: float | None = None
    value_min: float | None = None
    value_max: float | None = None
    source: str = Field(min_length=3)
    as_of: date = Field(default_factory=date.today)
    tag: str
    notes: str | None = None


def _seed(conn, key: str):
    seed = conn.execute(text(f"select {COST_COLS} from cost_items where company_id is null and key = :k"),
                        {"k": key}).mappings().first()
    if seed is None:
        raise HTTPException(404, f"Unknown cost key {key}.")
    return seed


_UPSERT = text("""insert into cost_items (company_id, key, value, value_min, value_max, unit, source, as_of, tag, notes)
                  values (:cid, :key, :value, :value_min, :value_max, :unit, :source, :as_of, :tag, :notes)
                  on conflict (company_id, key) do update set value = excluded.value, value_min = excluded.value_min,
                  value_max = excluded.value_max, unit = excluded.unit, source = excluded.source,
                  as_of = excluded.as_of, tag = excluded.tag, notes = excluded.notes""")


def _check_company(conn, cid: UUID | None) -> None:
    if cid and conn.execute(text("select 1 from companies where id = :id"), {"id": cid}).scalar() is None:
        raise HTTPException(404, "Company not found.")


@admin.put("/costs/{key}")
def edit_cost(key: str, body: CostEdit, p: Principal = Depends(require_admin),
              company_id: UUID | None = Query(None, description="Set to edit one company's override")):
    """Edit a platform seed (no company_id) or a company override. The source is prefixed 'Admin edit', which
    etl.costs never overwrites."""
    with get_engine().begin() as conn:
        seed = _seed(conn, key)
        _check_company(conn, company_id)
        item = {**body.model_dump(), "key": key, "unit": seed["unit"],
                "source": f"Admin edit ({p.email or p.phone}, {date.today()}): {body.source}"}
        try:
            row = validate_cost([item], body.as_of)[0]
        except ValueError as e:
            raise HTTPException(422, str(e))
        conn.execute(_UPSERT, {**row, "cid": company_id})
        return next(i for i in _costs(conn, company_id) if i["key"] == key)


class QuoteIn(BaseModel):
    vendor: str = Field(min_length=2, max_length=120)
    cost_key: str
    value: float = Field(ge=0)
    unit: str
    quoted_on: date
    notes: str | None = None
    company_id: UUID | None = Field(None, description="Set when the quote is for one company only")


@admin.post("/vendor-quotes", status_code=201)
def add_quote(body: QuoteIn, p: Principal = Depends(require_admin)):
    with get_engine().begin() as conn:
        seed = _seed(conn, body.cost_key)
        _check_company(conn, body.company_id)
        if body.unit != seed["unit"]:
            raise HTTPException(422, f"Unit must be {seed['unit']} for {body.cost_key}.")
        qid = conn.execute(text("""insert into vendor_quotes (company_id, vendor, cost_key, value, unit, quoted_on,
                                   notes, entered_by) values (:company_id, :vendor, :cost_key, :value, :unit, :quoted_on,
                                   :notes, :uid) returning id"""), {**body.model_dump(), "uid": p.user_id}).scalar()
        conn.execute(_UPSERT, dict(cid=body.company_id, key=body.cost_key, value=body.value, value_min=None,
                                   value_max=None, unit=seed["unit"], as_of=body.quoted_on, tag="real",
                                   source=f"Vendor quote: {body.vendor}, quoted {body.quoted_on}",
                                   notes=body.notes or seed["notes"]))
        cost = next(i for i in _costs(conn, body.company_id) if i["key"] == body.cost_key)
    return {"quote_id": qid, "cost": cost}


class CompanyIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,63}$")
    name: str = Field(min_length=2, max_length=200)
    user_email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    user_password: str


@admin.get("/companies")
def list_companies(_: Principal = Depends(require_admin)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select c.id, c.slug, c.name, c.created_at, count(u.id) users from companies c
                                    left join users u on u.company_id = c.id
                                    where coalesce((c.profile->>'simulated')::boolean, false) = false
                                    group by c.id order by c.slug""")).mappings()  # simulated (demo) companies are hidden
        return [{**r, "id": str(r["id"])} for r in rows]


@admin.post("/companies", status_code=201)
def create_company(body: CompanyIn, _: Principal = Depends(require_admin)):
    if get_settings().site_company:
        raise HTTPException(409, "This website serves one company. Set up a new website for another company.")
    try:
        with get_engine().begin() as conn:
            cid = conn.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, :n, "
                                    "'{}') returning id"), {"s": body.slug, "n": body.name}).scalar()
            uid = create_user(conn, body.user_email, body.user_password, "company_user", cid)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except IntegrityError:
        raise HTTPException(409, "That company slug or user email already exists.")
    return {"company_id": str(cid), "user_id": str(uid)}

