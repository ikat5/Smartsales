"""Job queue on the `jobs` table (Postgres instead of Redis + RQ: Redis cannot run on the dev machine; see log).

The API enqueues and returns a job id; the UI polls GET /jobs/{id}. A worker claims queued jobs with
FOR UPDATE SKIP LOCKED, so several workers never run the same job.
Run a worker:  python -m app.jobs          (polls every 2 s)
Drain once:    python -m app.jobs --once
Some kinds:    python -m app.jobs --kinds engine_run   (e.g. analysis on a bigger machine, uploads on the host)
API_JOB_KINDS=load_upload makes the API run those jobs itself on a thread (app.main), for a host too small for a
second process (Render free: 512 MB).
"""
import argparse
import json
import logging
import time
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app import blobs, uploads
from app.clock import now, today
from app.db import get_engine
from app.collect import worker
from app.trade import prices

L = logging.getLogger("jobs")


def enqueue(conn, company_id, kind: str, params: dict) -> str:
    return str(conn.execute(text("""insert into jobs (id, company_id, kind, status, params)
                                    values (gen_random_uuid(), :cid, :kind, 'queued', cast(:p as jsonb)) returning id"""),
                            dict(cid=company_id, kind=kind, p=json.dumps(params))).scalar())


def load_upload(job) -> dict:
    """Validate the stored file again against the current DB, then load its valid rows in one transaction."""
    with get_engine().begin() as conn:
        up = conn.execute(text("select id, kind, path from uploads where id = :id and company_id = :cid"),
                          {"id": job.params["upload_id"], "cid": job.company_id}).first()
        if up is None or not up.path:
            raise ValueError("upload not found or has no stored file")
        p = Path(up.path)  # the file is on this disk only if the upload came in on this machine
        raw = p.read_bytes() if p.exists() else blobs.get(conn, f"uploads/{job.company_id}/{p.name}")
        if raw is None:
            raise ValueError("the uploaded file is no longer stored: upload it again")
        df, rep = uploads.read_csv(raw, up.kind)
        clean = uploads.validate(up.kind, df, rep, conn, job.company_id) if df is not None else None
        report = rep.as_dict()
        if not report["can_load"]:
            raise ValueError("the file no longer passes the checks: " + "; ".join(
                i["message"] for i in report["issues"] if i["severity"] == "error"))
        listed = up.kind in ("products", "shops", "dealers", "salesmen")  # one row per code: say how many are new
        count = text(f"select count(*) from {up.kind if listed else 'products'} where company_id = :cid")
        before = conn.execute(count, {"cid": job.company_id}).scalar()
        if up.kind == "products":  # a new price list keeps the prices before it
            at = now()
            prices.apply_due(conn, job.company_id, today(at), at)
            old_prices = prices.current(conn, job.company_id)
        written = uploads.load(up.kind, clean, conn, job.company_id)
        if up.kind == "products":
            prices.record(conn, job.company_id, old_prices, today(at), at, None, uploads.LOADED_TAG)
        if listed:
            new = conn.execute(count, {"cid": job.company_id}).scalar() - before
            written |= dict(rows_new=new, rows_updated=written["rows_written"] - new)
        conn.execute(text("update uploads set status = 'loaded', rows = :n where id = :id"),
                     {"n": report["rows_valid"], "id": up.id})
    return {**written, "rows_valid": report["rows_valid"], "rows_excluded": report["rows_excluded"]}


def engine_run(job) -> dict:
    from engines.run import job_handler  # heavy imports (LightGBM, OR-Tools) only in the worker
    return job_handler(job)


HANDLERS = {"load_upload": load_upload, "engine_run": engine_run}


def run_one(kinds: list[str] | None = None) -> bool:
    """Claim and run one queued job (of `kinds`, default any). Returns False when there is none."""
    with get_engine().begin() as c:
        job = c.execute(text("""update jobs set status = 'running', updated_at = now() where id = (
                                  select id from jobs where status = 'queued'
                                  and (cast(:k as text[]) is null or kind = any(cast(:k as text[])))
                                  order by created_at for update skip locked limit 1)
                                returning id, company_id, kind, params"""), {"k": kinds}).first()
    if job is None:
        return False
    try:
        result, status, error = HANDLERS[job.kind](job), "succeeded", None
    except Exception as e:  # a failed job records its error; the worker keeps going
        L.exception("job %s failed", job.id)
        result, status, error = None, "failed", f"{type(e).__name__}: {e}"[:2000]
    with get_engine().begin() as c:
        c.execute(text("update jobs set status = :s, result = cast(:r as jsonb), error = :e, updated_at = now() "
                       "where id = :id"), dict(s=status, r=json.dumps(result), e=error, id=job.id))
        if status == "failed" and job.kind == "load_upload":
            c.execute(text("update uploads set status = 'failed' where id = :id and company_id = :cid"),
                      {"id": job.params.get("upload_id"), "cid": job.company_id})
    return True


def run_pending(kinds: list[str] | None = None) -> int:
    n = 0
    while run_one(kinds):
        n += 1
    return n


def work(kinds: list[str] | None = None) -> None:
    """Run jobs forever, and the data collection (app/collect/worker.py) whenever no job waits, whatever `kinds` says."""
    while True:
        try:
            if not run_one(kinds) and not worker.tick(now()):
                time.sleep(2)
        except OperationalError as e:  # database unreachable for a while (network, Neon): wait, then try again
            L.warning("database unreachable, retrying in 15 s: %s", str(e).splitlines()[0])
            time.sleep(15)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--once", action="store_true", help="run queued jobs, then exit")
    ap.add_argument("--kinds", help=f"comma-separated job kinds to run (default all: {', '.join(HANDLERS)})")
    args = ap.parse_args()
    kinds = args.kinds.split(",") if args.kinds else None
    if args.once:
        L.info("ran %d jobs", run_pending(kinds))
        return
    work(kinds)


if __name__ == "__main__":
    main()
