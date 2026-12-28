"""Admin console (Phase 5 rework): company status, users and data, for platform admins only.

Companies marked `profile.simulated` (the demo) are hidden from every admin list.
"""
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.config import get_settings
from app.db import get_engine
from app.routers.company import delete_company_data, window_of
from app.security import (
    MIN_PASSWORD,
    STAFF_ROLES,
    Principal,
    clear_auth_cache,
    create_user,
    hash_password,
    require_admin,
)

router = APIRouter(prefix="/admin", tags=["admin"])
REAL = "coalesce((c.profile->>'simulated')::boolean, false) = false"
STATS = f"""select c.id, c.slug, c.name, c.created_at,
    (select count(*) from users u where u.company_id = c.id) users,
    (select count(*) from shops s where s.company_id = c.id and s.removed_at is null) shops,
    (select count(*) from products p where p.company_id = c.id) products,
    (select count(*) from sales_weekly w where w.company_id = c.id) sales_rows,
    (select count(distinct week_start) from sales_weekly w where w.company_id = c.id) sales_weeks,
    (select max(created_at) from uploads x where x.company_id = c.id) last_upload,
    (select count(distinct engine) from engine_runs r where r.company_id = c.id and r.status = 'succeeded') engines_done,
    (select max(finished_at) from engine_runs r where r.company_id = c.id and r.status = 'succeeded') last_run
    from companies c where {REAL}"""


def _company_row(conn, cid: UUID) -> dict:
    r = conn.execute(text(STATS + " and c.id = :id"), {"id": cid}).mappings().first()
    if r is None:
        raise HTTPException(404, "Company not found.")
    return {**r, "id": str(r["id"])}


@router.get("/overview")
def overview(_: Principal = Depends(require_admin)):
    with get_engine().connect() as conn:
        rows = [{**r, "id": str(r["id"])} for r in conn.execute(text(STATS + " order by c.name")).mappings()]
        admins = conn.execute(text("select count(*) from users where role = 'admin'")).scalar()
    return {"companies": rows, "site_company": get_settings().site_company or None, "totals": {"companies": len(rows), "users": sum(r["users"] for r in rows), "admins": admins,
                                          "with_data": sum(1 for r in rows if r["sales_rows"]),
                                          "analysed": sum(1 for r in rows if r["engines_done"] >= 5)}}


@router.get("/companies/{cid}")
def company_detail(cid: UUID, _: Principal = Depends(require_admin)):
    # one round trip: Neon is 0.3-0.7 s away, and four separate queries made this page slow
    q = f"""select row_to_json(s) company,
        coalesce((select json_agg(u order by coalesce(u.email, u.phone)) from (select id, email, phone, role,
                  salesman_id, dealer_id, created_at from users where company_id = s.id) u), '[]') users,
        coalesce((select json_agg(sm order by sm.name) from (select id, ext_id, name, phone from salesmen
                  where company_id = s.id and removed_at is null) sm), '[]') salesmen,
        coalesce((select json_agg(dl order by dl.name) from (select id, code, name, area, phone from dealers
                  where company_id = s.id and removed_at is null) dl), '[]') dealers,
        coalesce((select json_agg(x) from (select kind, filename, rows, status, created_at from uploads
                  where company_id = s.id order by created_at desc limit 20) x), '[]') uploads,
        coalesce((select json_agg(r) from (select distinct on (engine) engine, status, finished_at from engine_runs
                  where company_id = s.id order by engine, started_at desc) r), '[]') engines
        from ({STATS} and c.id = :id) s"""
    with get_engine().connect() as conn:
        r = conn.execute(text(q), {"id": cid}).mappings().first()
    if r is None:
        raise HTTPException(404, "Company not found.")
    with get_engine().connect() as conn:
        return {**r, "window": window_of(conn, cid)}


class WindowIn(BaseModel):
    interval_days: int = Field(ge=0, le=90, description="days between two data updates of this company; 0 = no limit")
    reopen: bool = Field(False, description="allow the next update now, whatever the last update time")


@router.put("/companies/{cid}/update-window")
def set_update_window(cid: UUID, body: WindowIn, _: Principal = Depends(require_admin)):
    with get_engine().begin() as conn:
        _company_row(conn, cid)
        conn.execute(text("""update companies set profile = coalesce(profile, '{}'::jsonb)
                             || jsonb_build_object('update_interval_days', cast(:d as int))
                             || (case when :reopen then jsonb_build_object('reopened_at', cast(:t as text))
                                 else '{}'::jsonb end) where id = :id"""),
                     {"d": body.interval_days, "reopen": body.reopen, "t": datetime.now(timezone.utc).isoformat(),
                      "id": cid})
        return window_of(conn, cid)


class UserIn(BaseModel):
    email: str | None = None
    phone: str | None = None
    password: str
    role: Literal[STAFF_ROLES] = "company_user"
    salesman_id: int | None = None
    dealer_id: int | None = None


@router.post("/companies/{cid}/users", status_code=201)
def add_user(cid: UUID, body: UserIn, _: Principal = Depends(require_admin)):
    try:
        with get_engine().begin() as conn:
            _company_row(conn, cid)
            uid = create_user(conn, body.email, body.password, body.role, cid,
                              phone=body.phone, salesman_id=body.salesman_id, dealer_id=body.dealer_id)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except IntegrityError:
        raise HTTPException(409, "A user with that email or mobile number already exists.")
    return {"user_id": str(uid)}


def _company_user(conn, uid: UUID):
    r = conn.execute(text(f"""select u.id from users u join companies c on c.id = u.company_id
                              where u.id = :id and u.role != 'admin' and {REAL}"""), {"id": uid}).first()
    if r is None:
        raise HTTPException(404, "Company user not found.")


class PasswordIn(BaseModel):
    password: str


@router.post("/users/{uid}/password")
def reset_password(uid: UUID, body: PasswordIn, _: Principal = Depends(require_admin)):
    if len(body.password) < MIN_PASSWORD:
        raise HTTPException(422, f"password must have at least {MIN_PASSWORD} characters")
    with get_engine().begin() as conn:
        _company_user(conn, uid)
        conn.execute(text("update users set password_hash = :h where id = :id"), {"h": hash_password(body.password), "id": uid})
    return {"ok": True}


@router.delete("/users/{uid}", status_code=204)
def remove_user(uid: UUID, _: Principal = Depends(require_admin)):
    with get_engine().begin() as conn:
        _company_user(conn, uid)
        conn.execute(text("delete from users where id = :id"), {"id": uid})
    clear_auth_cache()  # a removed user's token stops working at once


@router.delete("/companies/{cid}/data")
def delete_data(cid: UUID, _: Principal = Depends(require_admin)):
    with get_engine().connect() as conn:
        _company_row(conn, cid)
    return {"deleted": delete_company_data(cid)}


@router.delete("/companies/{cid}", status_code=204)
def delete_company(cid: UUID, _: Principal = Depends(require_admin)):
    """Delete a company completely: its data, files, users and the company itself."""
    with get_engine().connect() as conn:
        _company_row(conn, cid)
    delete_company_data(cid)
    with get_engine().begin() as conn:
        conn.execute(text("delete from users where company_id = :id"), {"id": cid})
        conn.execute(text("delete from companies where id = :id"), {"id": cid})
    clear_auth_cache()
