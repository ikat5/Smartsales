from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.security.scope import Principal, scoped

TERMINAL = ("cancelled", "failed", "succeeded", "succeeded_with_fallback")


# Seconds a job may run. The forecast retrains every model on five datasets.
TIME_LIMITS = {"forecast": 6 * 3600, "optimize_routes": 3600, "network": 1800, "trucks": 1800,
               "allocate": 900}  # fmt: skip


async def enqueue(
    session: AsyncSession, who: Principal, kind: str, params: dict[str, Any]
) -> m.Job:
    job = m.Job(
        tenant_id=who.tenant_id, created_by=who.user_id, kind=kind, params=params,
        time_limit_s=TIME_LIMITS.get(kind, 900),
    )  # fmt: skip
    session.add(job)
    await session.commit()
    return job


async def get(session: AsyncSession, who: Principal, job_id: UUID) -> m.Job | None:
    return await session.scalar(scoped(m.Job, who).where(m.Job.id == job_id))


async def page(
    session: AsyncSession, who: Principal, active: bool, number: int, size: int
) -> tuple[list[m.Job], int]:
    stmt = scoped(m.Job, who)
    if active:
        stmt = stmt.where(m.Job.status.not_in(TERMINAL))
    total = await session.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await session.scalars(
        stmt.order_by(m.Job.created_at.desc(), m.Job.id).offset((number - 1) * size).limit(size)
    )
    return list(rows), total or 0


async def cancel(session: AsyncSession, who: Principal, job_id: UUID) -> m.Job | None:
    job = await session.scalar(scoped(m.Job, who).where(m.Job.id == job_id).with_for_update())
    if job is None:
        return None
    if job.status == "queued":
        job.status, job.cancel_requested = "cancelled", True
        job.finished_at = await session.scalar(select(func.now()))
    elif job.status == "running":
        job.status, job.cancel_requested = "cancelling", True
    await session.commit()
    return job
