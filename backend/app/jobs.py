"""Job queue on the `jobs` table (Postgres instead of Redis + RQ: Redis cannot run on the dev machine; see log).

The API enqueues and returns a job id; the UI polls GET /jobs/{id}. A worker claims queued jobs with
FOR UPDATE SKIP LOCKED, so several workers never run the same job.
Run a worker:  python -m app.jobs          (polls every 2 s)
Drain once:    python -m app.jobs --once
"""
import argparse
import json
import logging
import time
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app import uploads
from app.db import get_engine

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
        df, rep = uploads.read_csv(Path(up.path).read_bytes(), up.kind)
        clean = uploads.validate(up.kind, df, rep, conn, job.company_id) if df is not None else None
        report = rep.as_dict()
        if not report["can_load"]:
            raise ValueError("the file no longer passes the checks: " + "; ".join(
                i["message"] for i in report["issues"] if i["severity"] == "error"))
        written = uploads.load(up.kind, clean, conn, job.company_id)
        conn.execute(text("update uploads set status = 'loaded', rows = :n where id = :id"),
                     {"n": report["rows_valid"], "id": up.id})
    return {**written, "rows_valid": report["rows_valid"], "rows_excluded": report["rows_excluded"]}


def engine_run(job) -> dict:
    from engines.run import job_handler  # heavy imports (LightGBM, OR-Tools) only in the worker
    return job_handler(job)


HANDLERS = {"load_upload": load_upload, "engine_run": engine_run}


def run_one() -> bool:
    """Claim and run one queued job. Returns False when the queue is empty."""
    with get_engine().begin() as c:
        job = c.execute(text("""update jobs set status = 'running', updated_at = now() where id = (
                                  select id from jobs where status = 'queued' order by created_at
                                  for update skip locked limit 1)
                                returning id, company_id, kind, params""")).first()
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


def run_pending() -> int:
    n = 0
    while run_one():
        n += 1
    return n


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--once", action="store_true", help="run queued jobs, then exit")
    args = ap.parse_args()
    if args.once:
        L.info("ran %d jobs", run_pending())
        return
    while True:
        try:
            if not run_one():
                time.sleep(2)
        except OperationalError as e:  # database unreachable for a while (network, Neon): wait, then try again
            L.warning("database unreachable, retrying in 15 s: %s", str(e).splitlines()[0])
            time.sleep(15)


if __name__ == "__main__":
    main()
