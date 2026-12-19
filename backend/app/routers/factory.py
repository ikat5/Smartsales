"""Lane A: factory and data endpoints. Registered in app.main; add routes here, logic in app/factory/."""
import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import text

from app import uploads
from app.db import get_engine
from app.factory import excel_import
from app.factory.production_router import production_router
from app.routers.uploads import store_checked_upload
from app.security import CompanyCtx, company, writable_company

router = APIRouter(prefix="/factory", tags=["factory"])
router.include_router(production_router)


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
