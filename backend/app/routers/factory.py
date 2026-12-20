"""Lane A: factory and data endpoints. Registered in app.main; add routes here, logic in app/factory/."""
import json
from datetime import date

import pandas as pd
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import text

from app import uploads
from app.db import get_engine
from app.clock import today
from app.factory import excel_import
from app.factory.sr_targets import parse_month, respond_achievement
from app.report_frame import ReportQuery, report_query
from app.factory.production_router import production_router
from app.factory.stock_router import router as stock_router
from app.routers.uploads import store_checked_upload
from app.security import CompanyCtx, company, writable_company

router = APIRouter(prefix="/factory", tags=["factory"])
router.include_router(production_router)
router.include_router(stock_router)


def _mgmt(c: CompanyCtx = Depends(company)) -> CompanyCtx:
    if c.principal.role != "company_user":
        raise HTTPException(403, "Company management only.")
    return c


def _mgmt_write(c: CompanyCtx = Depends(writable_company)) -> CompanyCtx:
    if c.principal.role != "company_user":
        raise HTTPException(403, "Company management only.")
    return c


def _load_saved_mappings(conn, cid) -> dict:
    prof = conn.execute(text("select profile from companies where id = :id"), {"id": cid}).scalar() or {}
    return dict(prof.get("column_mappings") or {})


def _save_mapping(conn, cid, kind: str, entry: dict) -> None:
    mappings = _load_saved_mappings(conn, cid)
    mappings[kind] = entry
    conn.execute(
        text("update companies set profile = coalesce(profile, '{}'::jsonb) || jsonb_build_object('column_mappings', cast(:m as jsonb)) where id = :id"),
        {"m": json.dumps(mappings), "id": cid},
    )


@router.get("/import/mappings")
def get_import_mappings(c: CompanyCtx = Depends(_mgmt)):
    with get_engine().connect() as conn:
        return _load_saved_mappings(conn, c.id)


@router.post("/import/preview")
def preview_import(
    kind: str = Form(...),
    file: UploadFile = File(...),
    sheet: str | None = Form(None),
    header_row: int | None = Form(None),
    subheader_row: bool | None = Form(None),
    c: CompanyCtx = Depends(_mgmt_write),
):
    if kind not in uploads.TEMPLATES:
        raise HTTPException(422, f"Unknown upload kind '{kind}'.")
    raw = file.file.read(uploads.MAX_BYTES + 1)
    if len(raw) > uploads.MAX_BYTES:
        raise HTTPException(413, f"The file is larger than {uploads.MAX_BYTES // 2**20} MB.")
    fn = (file.filename or "upload.xlsx")[:255]
    try:
        sheets, active, grid = excel_import.read_raw_grid(raw, fn, sheet)
        auto_h, auto_sub = excel_import.detect_header_row(grid, kind)
        h = auto_h if header_row is None else header_row
        sub = auto_sub if subheader_row is None else subheader_row
        headers, rows = excel_import.extract_table(grid, h, sub)
    except ValueError as e:
        raise HTTPException(422, str(e))
    with get_engine().connect() as conn:
        saved = _load_saved_mappings(conn, c.id).get(kind)
    return {
        "kind": kind,
        "filename": fn,
        "sheets": sheets,
        "sheet": active,
        "total_rows": len(grid),
        "header_row": h,
        "subheader_row": sub,
        "headers": headers,
        "preview_rows": rows[:10],
        "saved_mapping": saved,
        "suggested_mapping": excel_import.suggest_mapping(headers, kind),
        "template": {
            "required": excel_import.required_targets(kind),
            "optional": [col for col in uploads.TEMPLATES[kind]["required"] + uploads.TEMPLATES[kind]["optional"]
                         if col not in excel_import.required_targets(kind)],
        },
    }


@router.post("/import", status_code=201)
def import_mapped(
    kind: str = Form(...),
    file: UploadFile = File(...),
    sheet: str | None = Form(None),
    header_row: int | None = Form(None),
    subheader_row: bool | None = Form(None),
    mapping: str | None = Form(None),
    save_mapping: bool = Form(True),
    c: CompanyCtx = Depends(_mgmt_write),
):
    if kind not in uploads.TEMPLATES:
        raise HTTPException(422, f"Unknown upload kind '{kind}'.")
    raw = file.file.read(uploads.MAX_BYTES + 1)
    if len(raw) > uploads.MAX_BYTES:
        raise HTTPException(413, f"The file is larger than {uploads.MAX_BYTES // 2**20} MB.")
    fn = (file.filename or "upload.xlsx")[:255]
    parsed_map: dict[str, str] | None = None
    if mapping is not None:
        try:
            parsed_map = json.loads(mapping)
            if not isinstance(parsed_map, dict):
                raise ValueError("mapping must be a JSON object")
        except ValueError as e:
            raise HTTPException(422, f"Invalid mapping JSON: {e}")

    with get_engine().begin() as conn:
        saved = _load_saved_mappings(conn, c.id).get(kind) or {}
        try:
            _, active, grid = excel_import.read_raw_grid(raw, fn, sheet or saved.get("sheet"))
            auto_h, auto_sub = excel_import.detect_header_row(grid, kind)
            h = header_row if header_row is not None else saved.get("header_row", auto_h)
            sub = subheader_row if subheader_row is not None else saved.get("subheader_row", auto_sub)
            headers, rows = excel_import.extract_table(grid, h, sub)
            chosen_map = parsed_map if parsed_map is not None else (saved.get("mapping") or excel_import.suggest_mapping(headers, kind))
            clean_map = excel_import.validate_mapping(chosen_map, headers, kind)
            df, stats = excel_import.apply_mapping(headers, rows, kind, clean_map)
        except ValueError as e:
            raise HTTPException(422, str(e))
        if save_mapping:
            _save_mapping(conn, c.id, kind, {"sheet": active, "header_row": h, "subheader_row": sub, "mapping": clean_map})
        res = store_checked_upload(conn, c, kind, fn, excel_import.to_canonical_csv(df))
    res["import_stats"] = stats
    return res


class SrTargetIn(BaseModel):
    salesman_id: int = Field(gt=0)
    product_id: int = Field(gt=0)
    month: str
    target_qty: float = Field(ge=0)


@router.get("/sr-targets")
def list_sr_targets(
    month: str | None = Query(None, description="YYYY-MM or YYYY-MM-DD (defaults to current month)"),
    now: date = Depends(today),
    c: CompanyCtx = Depends(_mgmt),
):
    try:
        m = parse_month(month) if month else date(now.year, now.month, 1)
    except ValueError as e:
        raise HTTPException(422, str(e))
    with get_engine().connect() as conn:
        items = conn.execute(text("""
            select t.salesman_id, m.ext_id salesman_code, m.name salesman_name, m.phone salesman_phone,
                   t.product_id, p.sku, p.name product_name, t.month, t.target_qty, t.source_tag
            from sr_targets t
            join salesmen m on m.id = t.salesman_id and m.company_id = t.company_id
            join products p on p.id = t.product_id and p.company_id = t.company_id
            where t.company_id = :cid and t.month = :month
            order by m.name, p.name
        """), {"cid": c.id, "month": m}).mappings().all()
        salesmen = conn.execute(text("""
            select id, ext_id, name, phone from salesmen where company_id = :cid order by name
        """), {"cid": c.id}).mappings().all()
        products = conn.execute(text("""
            select id, sku, name from products where company_id = :cid order by name
        """), {"cid": c.id}).mappings().all()
    return {
        "month": m.isoformat(),
        "items": [{**r, "month": r["month"].isoformat(), "target_qty": float(r["target_qty"])} for r in items],
        "salesmen": [dict(s) for s in salesmen],
        "products": [dict(p) for p in products],
    }


@router.put("/sr-targets")
def upsert_sr_target(body: SrTargetIn, c: CompanyCtx = Depends(_mgmt_write)):
    try:
        m = parse_month(body.month)
    except ValueError as e:
        raise HTTPException(422, str(e))
    with get_engine().begin() as conn:
        sm = conn.execute(text("select 1 from salesmen where id = :id and company_id = :cid"),
                          {"id": body.salesman_id, "cid": c.id}).scalar()
        pr = conn.execute(text("select 1 from products where id = :id and company_id = :cid"),
                          {"id": body.product_id, "cid": c.id}).scalar()
        if sm is None or pr is None:
            raise HTTPException(404, "Salesman or product not found in your company.")
        conn.execute(text("""
            insert into sr_targets (company_id, salesman_id, product_id, month, target_qty, source_tag)
            values (:cid, :sid, :pid, :m, :qty, 'real')
            on conflict (salesman_id, product_id, month) do update set
              target_qty = excluded.target_qty, source_tag = 'real'
        """), {"cid": c.id, "sid": body.salesman_id, "pid": body.product_id, "m": m, "qty": body.target_qty})
    return {
        "salesman_id": body.salesman_id,
        "product_id": body.product_id,
        "month": m.isoformat(),
        "target_qty": float(body.target_qty),
        "source_tag": "real",
    }


@router.delete("/sr-targets", status_code=204)
def delete_sr_target(salesman_id: int = Query(gt=0), product_id: int = Query(gt=0), month: str = Query(...),
                     c: CompanyCtx = Depends(_mgmt_write)):
    try:
        m = parse_month(month)
    except ValueError as e:
        raise HTTPException(422, str(e))
    with get_engine().begin() as conn:
        n = conn.execute(text("""
            delete from sr_targets where company_id = :cid and salesman_id = :sid
              and product_id = :pid and month = :m
        """), {"cid": c.id, "sid": salesman_id, "pid": product_id, "m": m}).rowcount
        if not n:
            raise HTTPException(404, "Target not found.")


_ACHIEVEMENT_SQL = text("""
with tgt as (
    select salesman_id, product_id, sum(target_qty)::float8 target_qty, min(source_tag) source_tag
    from sr_targets
    where company_id = :cid and month between date_trunc('month', cast(:date_from as date))::date
                                          and date_trunc('month', cast(:date_to as date))::date
    group by salesman_id, product_id
),
ord as (
    select o.salesman_id, ol.product_id,
           sum(ol.qty)::float8 ordered_qty,
           sum(coalesce(ol.delivered_qty, 0))::float8 delivered_qty,
           min(ol.source_tag) source_tag
    from orders o
    join order_lines ol on ol.order_id = o.id and ol.company_id = o.company_id
    where o.company_id = :cid and o.status <> 'cancelled'
      and o.order_day between :date_from and :date_to
    group by o.salesman_id, ol.product_id
),
pairs as (
    select salesman_id, product_id from tgt
    union
    select salesman_id, product_id from ord
),
latest_market as (
    select distinct on (a.salesman_id) a.salesman_id, a.market_id, mk.name market
    from sr_assignments a
    join markets mk on mk.id = a.market_id and mk.company_id = a.company_id
    where a.company_id = :cid and a.day <= :date_to
    order by a.salesman_id, a.day desc
)
select m.id sr_id, m.name sr, m.phone sr_phone,
       lm.market_id, lm.market,
       (select d.name from admin_units u join admin_units d on d.id = u.district_id
        where u.id = m.base_union_or_ward_id) region,
       p.sku, p.name product,
       coalesce(t.target_qty, 0)::float8 target_qty,
       coalesce(o.ordered_qty, 0)::float8 ordered_qty,
       coalesce(o.delivered_qty, 0)::float8 delivered_qty,
       coalesce(t.source_tag, o.source_tag, 'real') source_tag
from pairs pr
join salesmen m on m.id = pr.salesman_id and m.company_id = :cid
join products p on p.id = pr.product_id and p.company_id = :cid
left join tgt t on t.salesman_id = pr.salesman_id and t.product_id = pr.product_id
left join ord o on o.salesman_id = pr.salesman_id and o.product_id = pr.product_id
left join latest_market lm on lm.salesman_id = pr.salesman_id
order by m.name, p.name
""")


@router.get("/sr-targets/report")
def sr_targets_report(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(_mgmt)):
    with get_engine().connect() as conn:
        df = pd.read_sql(_ACHIEVEMENT_SQL, conn, params=dict(cid=c.id, date_from=q.date_from, date_to=q.date_to))
    return respond_achievement(df, q)
