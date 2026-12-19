"""Upload flow (section 6.6): template -> upload + quality report -> confirm (202 + job id) -> poll the job."""
import json
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy import text

from app import blobs, jobs, uploads
from app.db import get_engine
from app.security import CompanyCtx, company, writable_company

router = APIRouter(tags=["uploads"])
Kind = Literal[tuple(uploads.TEMPLATES)]


@router.get("/uploads/templates")
def templates():
    return {"required_files": uploads.REQUIRED_FILES, "templates": uploads.TEMPLATES,
            "rules": {"encoding": "UTF-8", "dates": "YYYY-MM-DD (visit_ts: YYYY-MM-DD HH:MM, Bangladesh time)",
                      "order": "shops and products before sales and stock; salesmen before visits"}}


@router.get("/uploads/templates/{kind}.csv", response_class=PlainTextResponse)
def template_file(kind: Kind):
    return PlainTextResponse(uploads.template_csv(kind), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'})


def store_checked_upload(conn, c: CompanyCtx, kind: str, filename: str, raw_csv: bytes) -> dict:
    """Validate canonical UTF-8 CSV bytes, store if loadable, and record upload + quality report."""
    upload_id = uuid.uuid4()
    df, rep = uploads.read_csv(raw_csv, kind)
    if df is not None:
        uploads.validate(kind, df, rep, conn, c.id)
    report = rep.as_dict()
    path = None
    if report["can_load"]:
        d = uploads.UPLOAD_DIR / str(c.id)
        d.mkdir(parents=True, exist_ok=True)
        path = d / f"{upload_id}.csv"
        path.write_bytes(raw_csv)
        blobs.put(conn, f"uploads/{c.id}/{upload_id}.csv", raw_csv)  # the worker may run on another machine
    status = "validated" if report["can_load"] else "rejected"
    conn.execute(text("""insert into uploads (id, company_id, kind, filename, rows, status, path)
                         values (:id, :cid, :kind, :fn, :rows, :status, :path)"""),
                 dict(id=upload_id, cid=c.id, kind=kind, fn=(filename or "upload.csv")[:255],
                      rows=report["rows_in"], status=status, path=str(path) if path else None))
    conn.execute(text("""insert into data_quality_reports (company_id, upload_id, report)
                         values (:cid, :id, cast(:r as jsonb))"""),
                 dict(cid=c.id, id=upload_id, r=json.dumps(report)))
    return {"upload_id": str(upload_id), "status": status, "report": report}


@router.post("/uploads", status_code=201)
def upload(kind: Kind = Form(...), file: UploadFile = File(...), c: CompanyCtx = Depends(writable_company)):
    from app.factory import excel_import

    raw = file.file.read(uploads.MAX_BYTES + 1)
    if len(raw) > uploads.MAX_BYTES:
        raise HTTPException(413, f"The file is larger than {uploads.MAX_BYTES // 2**20} MB.")
    fn = (file.filename or "upload.csv")[:255]
    with get_engine().begin() as conn:
        raw_csv = raw
        if excel_import.is_spreadsheet(fn):
            try:
                prof = conn.execute(text("select profile from companies where id = :id"), {"id": c.id}).scalar() or {}
                saved = (prof.get("column_mappings") or {}).get(kind) or {}
                _, _, grid = excel_import.read_raw_grid(raw, fn, saved.get("sheet"))
                h_row, sub = (saved["header_row"], bool(saved.get("subheader_row"))) if "header_row" in saved else excel_import.detect_header_row(grid, kind)
                headers, rows = excel_import.extract_table(grid, h_row, sub)
                mapping = saved.get("mapping") or excel_import.suggest_mapping(headers, kind)
                df, _ = excel_import.apply_mapping(headers, rows, kind, mapping)
                raw_csv = excel_import.to_canonical_csv(df)
            except ValueError as e:
                raise HTTPException(422, str(e))
        return store_checked_upload(conn, c, kind, fn, raw_csv)


_SELECT = """select u.id, u.kind, u.filename, u.rows, u.status, u.created_at,
             (select report from data_quality_reports r where r.upload_id = u.id and r.company_id = u.company_id
              order by r.id desc limit 1) report
             from uploads u where u.company_id = :cid"""


@router.get("/uploads")
def list_uploads(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text(_SELECT + " order by u.created_at desc"), {"cid": c.id}).mappings().all()
    return [{**r, "id": str(r["id"])} for r in rows]


@router.get("/uploads/{upload_id}")
def get_upload(upload_id: uuid.UUID, c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        r = conn.execute(text(_SELECT + " and u.id = :id"), {"cid": c.id, "id": upload_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Upload not found.")
    return {**r, "id": str(r["id"])}


@router.post("/uploads/{upload_id}/confirm", status_code=202)
def confirm(upload_id: uuid.UUID, c: CompanyCtx = Depends(writable_company)):
    with get_engine().begin() as conn:
        status = conn.execute(text("select status from uploads where id = :id and company_id = :cid"),
                              {"id": upload_id, "cid": c.id}).scalar()
        if status is None:
            raise HTTPException(404, "Upload not found.")
        n = conn.execute(text("update uploads set status = 'queued' where id = :id and company_id = :cid "
                              "and status = 'validated'"), {"id": upload_id, "cid": c.id}).rowcount
        if not n:
            raise HTTPException(409, f"This upload is {status}; only a validated upload can be loaded.")
        job_id = jobs.enqueue(conn, c.id, "load_upload", {"upload_id": str(upload_id)})
    return {"job_id": job_id, "upload_id": str(upload_id), "status": "queued"}


@router.get("/jobs", tags=["jobs"])
def list_jobs(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select id, kind, status, params, result, error, created_at, updated_at from jobs
                                    where company_id = :cid order by created_at desc limit 100"""),
                            {"cid": c.id}).mappings().all()
    return [{**r, "id": str(r["id"])} for r in rows]


@router.get("/jobs/{job_id}", tags=["jobs"])
def get_job(job_id: uuid.UUID, c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        r = conn.execute(text("""select id, kind, status, params, result, error, created_at, updated_at from jobs
                                 where company_id = :cid and id = :id"""), {"cid": c.id, "id": job_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Job not found.")
    return {**r, "id": str(r["id"])}
