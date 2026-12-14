"""Run queued jobs: `python -m smartsales_api.jobs.worker`.

Handlers call `ctx.stage(...)` between steps; that is where cancel and the time limit are checked.
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.logs import setup_logging
from smartsales_api.settings import get_settings

# Named, not __name__: under `python -m` that is "__main__" and would log nothing.
log = logging.getLogger("smartsales_api.jobs.worker")
HEARTBEAT_S = 10
STALE_AFTER = timedelta(seconds=60)
POLL_S = 5

Sessions = async_sessionmaker[AsyncSession]


class Cancelled(Exception):
    pass


class JobContext:
    def __init__(self, sessions: Sessions, job: m.Job) -> None:
        self.sessions = sessions
        self.job_id: UUID = job.id
        self.tenant_id: UUID = job.tenant_id
        self.params: dict[str, Any] = job.params

    async def stage(self, name: str, progress: float) -> None:
        async with self.sessions.begin() as session:
            job = await session.get_one(m.Job, self.job_id)
            if job.cancel_requested:
                raise Cancelled
            job.stage, job.progress = name, progress


# A handler returns a result reference; {"fallback": True} marks a fallback answer.
Handler = Callable[[JobContext], Awaitable[dict[str, Any] | None]]
# shortcut: a handler that blocks the event loop cannot be interrupted or send heartbeats;
# run CPU-heavy stages with asyncio.to_thread.
HANDLERS: dict[str, Handler] = {}


async def fail_stale(sessions: Sessions) -> None:
    async with sessions.begin() as session:
        await session.execute(
            update(m.Job)
            .where(
                m.Job.status.in_(("running", "cancelling")),
                m.Job.heartbeat_at < func.now() - STALE_AFTER,
            )
            .values(
                status="failed",
                finished_at=func.now(),
                error={
                    "title": "Worker stopped",
                    "detail": "The job did not finish. Run it again.",
                },
            )
        )


async def _claim(sessions: Sessions) -> m.Job | None:
    async with sessions.begin() as session:
        job = await session.scalar(
            select(m.Job)
            .where(m.Job.status == "queued")
            .order_by(m.Job.created_at)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if job:
            job.status = "running"
            job.started_at = job.heartbeat_at = await session.scalar(select(func.now()))
        return job


async def _heartbeat(sessions: Sessions, job_id: UUID) -> None:
    while True:
        await asyncio.sleep(HEARTBEAT_S)
        try:
            async with sessions.begin() as session:
                await session.execute(
                    update(m.Job).where(m.Job.id == job_id).values(heartbeat_at=func.now())
                )
        except Exception as exc:  # a network blip; try again at the next beat
            log.warning("heartbeat failed: %s", type(exc).__name__)


async def run_one(sessions: Sessions) -> bool:
    """Run the oldest queued job. False if there was none."""
    job = await _claim(sessions)
    if job is None:
        return False
    beat = asyncio.create_task(_heartbeat(sessions, job.id))
    values: dict[str, Any] = {}
    try:
        handler = HANDLERS.get(job.kind)
        if handler is None:
            raise LookupError(f"no handler for {job.kind}")
        result = await asyncio.wait_for(handler(JobContext(sessions, job)), job.time_limit_s)
        fallback = bool(result and result.get("fallback"))
        values = {
            "status": "succeeded_with_fallback" if fallback else "succeeded",
            "progress": 1.0,
            "result_ref": result,
        }
    except Cancelled:
        values = {"status": "cancelled"}
    except TimeoutError:
        detail = f"It ran longer than {job.time_limit_s} seconds."
        values = {"status": "failed", "error": {"title": "Time limit reached", "detail": detail}}
    except Exception as exc:  # one bad job must not stop the worker
        log.exception("job %s failed", job.id)
        values = {
            "status": "failed",
            "error": {"title": "Job failed", "detail": type(exc).__name__},
        }
    finally:
        beat.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await beat
    async with sessions.begin() as session:
        await session.execute(
            update(m.Job).where(m.Job.id == job.id).values(finished_at=func.now(), **values)
        )
    return True


async def work() -> None:
    settings = get_settings()
    engine = make_engine(
        settings.database_url_direct.get_secret_value(), settings.db_statement_cache_size
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    from smartsales_api.jobs import handlers  # imports this module, so not at the top

    handlers.install()
    log.info("worker started")
    try:
        while True:
            try:
                await fail_stale(sessions)
                busy = await run_one(sessions)
            except Exception as exc:  # database unreachable; an unfinished job goes stale
                log.warning("worker pass failed: %s", type(exc).__name__)
                busy = False
            if not busy:
                await asyncio.sleep(POLL_S)
    finally:
        await engine.dispose()


def main() -> None:
    setup_logging()
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(work())


if __name__ == "__main__":
    main()
