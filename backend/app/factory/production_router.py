"""Raw materials and daily production entry endpoints (A1)."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app import clock
from app.db import get_engine
from app.factory.production import (
    compute_wastage,
    resolve_output_lines,
    validate_input_ids,
    validate_production_day,
    validate_raw_material,
)
from app.security import CompanyCtx, company_for

production_router = APIRouter()

_factory_read = company_for("company_user", "production")


def _factory_write(c: CompanyCtx = Depends(_factory_read)) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


class RawMaterialIn(BaseModel):
    name: str
    code: str | None = None
    unit: str | None = "kg"


class ProductionInputIn(BaseModel):
    raw_material_id: int
    kg: float


class ProductionOutputIn(BaseModel):
    product_id: int
    cartons: float
    kg: float | None = None


class ProductionDayIn(BaseModel):
    manpower: int | None = None
    note: str | None = None
    inputs: list[ProductionInputIn] = Field(default_factory=list)
    outputs: list[ProductionOutputIn] = Field(default_factory=list)


def _load_day_payload(conn, cid, target_day: date, recent_limit: int = 30) -> dict:
    pd_row = conn.execute(
        text("""select id, day, manpower, note, source_tag
                from production_days
                where company_id = :cid and day = :day"""),
        {"cid": cid, "day": target_day},
    ).mappings().first()

    inputs: list[dict] = []
    outputs: list[dict] = []
    if pd_row is not None:
        in_rows = conn.execute(
            text("""select pi.raw_material_id, rm.code, rm.name, rm.unit, pi.kg
                    from production_inputs pi
                    join raw_materials rm on rm.id = pi.raw_material_id and rm.company_id = :cid
                    where pi.company_id = :cid and pi.production_day_id = :pdid
                    order by lower(rm.name), rm.id"""),
            {"cid": cid, "pdid": pd_row["id"]},
        ).mappings().all()
        inputs = [
            {
                "raw_material_id": r["raw_material_id"],
                "code": r["code"],
                "name": r["name"],
                "unit": r["unit"],
                "kg": float(r["kg"]),
            }
            for r in in_rows
        ]
        out_rows = conn.execute(
            text("""select po.product_id, pr.sku, pr.name, pr.case_size, pr.weight_g, pr.attrs, po.cartons, po.kg
                    from production_outputs po
                    join products pr on pr.id = po.product_id and pr.company_id = :cid
                    where po.company_id = :cid and po.production_day_id = :pdid
                    order by lower(pr.name), pr.id"""),
            {"cid": cid, "pdid": pd_row["id"]},
        ).mappings().all()
        outputs = [
            {
                "product_id": r["product_id"],
                "sku": r["sku"],
                "name": r["name"],
                "case_size": r["case_size"],
                "weight_g": float(r["weight_g"]) if r["weight_g"] is not None else None,
                "volume": (r["attrs"] or {}).get("volume"),
                "cartons": float(r["cartons"]),
                "kg": float(r["kg"]) if r["kg"] is not None else None,
            }
            for r in out_rows
        ]

    wastage = compute_wastage([r["kg"] for r in inputs], [r["kg"] for r in outputs])

    recent_rows = conn.execute(
        text("""select d.day, d.manpower, d.note, d.source_tag,
                       coalesce((select sum(kg) from production_inputs i
                                 where i.company_id = :cid and i.production_day_id = d.id), 0) as input_kg,
                       coalesce((select sum(kg) from production_outputs o
                                 where o.company_id = :cid and o.production_day_id = d.id), 0) as output_kg
                from production_days d
                where d.company_id = :cid
                order by d.day desc
                limit :lim"""),
        {"cid": cid, "lim": recent_limit},
    ).mappings().all()
    recent_days = []
    for r in recent_rows:
        w = compute_wastage([float(r["input_kg"])], [float(r["output_kg"])])
        recent_days.append({
            "day": r["day"].isoformat(),
            "manpower": r["manpower"],
            "note": r["note"],
            "source_tag": r["source_tag"],
            **w,
        })

    return {
        "day": target_day.isoformat(),
        "exists": pd_row is not None,
        "manpower": pd_row["manpower"] if pd_row else None,
        "note": pd_row["note"] if pd_row else None,
        "source_tag": pd_row["source_tag"] if pd_row else None,
        "inputs": inputs,
        "outputs": outputs,
        **wastage,
        "recent_days": recent_days,
    }


@production_router.get("/raw-materials")
def list_raw_materials(
    q: str | None = None,
    limit: int = Query(500, ge=1, le=2000),
    c: CompanyCtx = Depends(_factory_read),
):
    needle = (q or "").strip()
    sql = """select id, code, name, unit, source_tag
             from raw_materials
             where company_id = :cid"""
    params: dict = {"cid": c.id, "lim": limit}
    if needle:
        sql += " and (name ilike :q or coalesce(code, '') ilike :q or unit ilike :q)"
        params["q"] = f"%{needle}%"
    sql += " order by lower(name), id limit :lim"
    with get_engine().connect() as conn:
        rows = conn.execute(text(sql), params).mappings().all()
    return [dict(r) for r in rows]


@production_router.post("/raw-materials", status_code=201)
def create_raw_material(body: RawMaterialIn, c: CompanyCtx = Depends(_factory_write)):
    try:
        name, code, unit = validate_raw_material(body.name, body.code, body.unit)
    except ValueError as e:
        raise HTTPException(422, str(e))
    try:
        with get_engine().begin() as conn:
            row = conn.execute(
                text("""insert into raw_materials (company_id, code, name, unit, source_tag)
                        values (:cid, :code, :name, :unit, 'real')
                        returning id, code, name, unit, source_tag"""),
                {"cid": c.id, "code": code, "name": name, "unit": unit},
            ).mappings().one()
    except IntegrityError:
        raise HTTPException(409, f"A raw material named '{name}' already exists.")
    return dict(row)


@production_router.put("/raw-materials/{raw_material_id}")
def update_raw_material(raw_material_id: int, body: RawMaterialIn, c: CompanyCtx = Depends(_factory_write)):
    try:
        name, code, unit = validate_raw_material(body.name, body.code, body.unit)
    except ValueError as e:
        raise HTTPException(422, str(e))
    try:
        with get_engine().begin() as conn:
            row = conn.execute(
                text("""update raw_materials
                        set name = :name, code = :code, unit = :unit, source_tag = 'real'
                        where id = :id and company_id = :cid
                        returning id, code, name, unit, source_tag"""),
                {"id": raw_material_id, "cid": c.id, "name": name, "code": code, "unit": unit},
            ).mappings().first()
    except IntegrityError:
        raise HTTPException(409, f"A raw material named '{name}' already exists.")
    if row is None:
        raise HTTPException(404, "Raw material not found.")
    return dict(row)


@production_router.get("/production/options")
def production_options(
    q: str | None = None,
    limit: int = Query(500, ge=1, le=2000),
    c: CompanyCtx = Depends(_factory_read),
):
    needle = (q or "").strip()
    p_sql = "select id, sku, name, case_size, weight_g, attrs, source_tag from products where company_id = :cid"
    rm_sql = "select id, code, name, unit, source_tag from raw_materials where company_id = :cid"
    params: dict = {"cid": c.id, "lim": limit}
    if needle:
        p_sql += " and (name ilike :q or sku ilike :q)"
        rm_sql += " and (name ilike :q or coalesce(code, '') ilike :q)"
        params["q"] = f"%{needle}%"
    p_sql += " order by lower(name), id limit :lim"
    rm_sql += " order by lower(name), id limit :lim"
    with get_engine().connect() as conn:
        products = [
            {
                "id": r["id"],
                "sku": r["sku"],
                "name": r["name"],
                "case_size": r["case_size"],
                "weight_g": float(r["weight_g"]) if r["weight_g"] is not None else None,
                "attrs": r["attrs"] or {},
                "source_tag": r["source_tag"],
            }
            for r in conn.execute(text(p_sql), params).mappings().all()
        ]
        raw_materials = [dict(r) for r in conn.execute(text(rm_sql), params).mappings().all()]
    return {"products": products, "raw_materials": raw_materials}


@production_router.get("/production")
def get_production_day(
    day: date | None = None,
    limit: int = Query(30, ge=1, le=100),
    today_date: date = Depends(clock.today),
    c: CompanyCtx = Depends(_factory_read),
):
    target_day = day or today_date
    with get_engine().connect() as conn:
        return _load_day_payload(conn, c.id, target_day, recent_limit=limit)


@production_router.put("/production/{day}")
def save_production_day(
    day: date,
    body: ProductionDayIn,
    c: CompanyCtx = Depends(_factory_write),
):
    in_dicts = [x.model_dump() for x in body.inputs]
    out_dicts = [x.model_dump() for x in body.outputs]
    try:
        validate_production_day(body.manpower, in_dicts, out_dicts)
    except ValueError as e:
        raise HTTPException(422, str(e))

    with get_engine().begin() as conn:
        rm_ids = [x["raw_material_id"] for x in in_dicts]
        known_rm = (
            set(
                conn.execute(
                    text("select id from raw_materials where company_id = :cid and id = any(:ids)"),
                    {"cid": c.id, "ids": rm_ids},
                ).scalars()
            )
            if rm_ids
            else set()
        )
        prod_ids = [x["product_id"] for x in out_dicts]
        prod_rows = (
            conn.execute(
                text("select id, case_size, weight_g from products where company_id = :cid and id = any(:ids)"),
                {"cid": c.id, "ids": prod_ids},
            ).mappings().all()
            if prod_ids
            else []
        )
        products_by_id = {r["id"]: dict(r) for r in prod_rows}

        try:
            clean_inputs = validate_input_ids(in_dicts, known_rm)
            clean_outputs = resolve_output_lines(out_dicts, products_by_id)
        except ValueError as e:
            raise HTTPException(422, str(e))

        note = (body.note or "").strip() or None
        pd_id = conn.execute(
            text("""insert into production_days (company_id, day, manpower, note, entered_by, source_tag)
                    values (:cid, :day, :manpower, :note, :uid, 'real')
                    on conflict (company_id, day) do update set
                      manpower = excluded.manpower,
                      note = excluded.note,
                      entered_by = excluded.entered_by,
                      source_tag = 'real'
                    returning id"""),
            {"cid": c.id, "day": day, "manpower": body.manpower, "note": note, "uid": c.principal.user_id},
        ).scalar_one()

        conn.execute(
            text("delete from production_inputs where company_id = :cid and production_day_id = :pdid"),
            {"cid": c.id, "pdid": pd_id},
        )
        conn.execute(
            text("delete from production_outputs where company_id = :cid and production_day_id = :pdid"),
            {"cid": c.id, "pdid": pd_id},
        )

        if clean_inputs:
            conn.execute(
                text("""insert into production_inputs (production_day_id, raw_material_id, company_id, kg, source_tag)
                        values (:pdid, :raw_material_id, :cid, :kg, 'real')"""),
                [{"pdid": pd_id, "cid": c.id, **r} for r in clean_inputs],
            )
        if clean_outputs:
            conn.execute(
                text("""insert into production_outputs (production_day_id, product_id, company_id, cartons, kg, source_tag)
                        values (:pdid, :product_id, :cid, :cartons, :kg, 'real')"""),
                [{"pdid": pd_id, "cid": c.id, **r} for r in clean_outputs],
            )

        return _load_day_payload(conn, c.id, day)
