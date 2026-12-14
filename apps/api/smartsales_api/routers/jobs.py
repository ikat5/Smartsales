import asyncio
from collections.abc import AsyncIterator
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from sse_starlette.sse import EventSourceResponse

from smartsales_api.deps import PrincipalDep, SessionDep
from smartsales_api.schemas.common import PROBLEMS, Page
from smartsales_api.schemas.jobs import JobOut
from smartsales_api.services import jobs

router = APIRouter(prefix="/jobs", tags=["jobs"], responses=PROBLEMS)
SSE_POLL_S = 1.0


@router.get("")
async def list_jobs(
    who: PrincipalDep,
    session: SessionDep,
    active: bool = False,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(20, ge=1, le=100, alias="pageSize"),
) -> Page[JobOut]:
    rows, total = await jobs.page(session, who, active, page, page_size)
    return Page(items=[JobOut.of(j) for j in rows], total=total, page=page, page_size=page_size)


@router.get("/{job_id}")
async def get_job(job_id: UUID, who: PrincipalDep, session: SessionDep) -> JobOut:
    job = await jobs.get(session, who, job_id)
    if job is None:
        raise HTTPException(404, "No such job.")
    return JobOut.of(job)


@router.post("/{job_id}/cancel")
async def cancel_job(job_id: UUID, who: PrincipalDep, session: SessionDep) -> JobOut:
    job = await jobs.get(session, who, job_id)
    if job is None:
        raise HTTPException(404, "No such job.")
    if job.created_by != who.user_id and "job.cancel" not in who.permissions:
        raise HTTPException(403, "You can cancel only your own jobs.")
    cancelled = await jobs.cancel(session, who, job_id)
    assert cancelled is not None
    return JobOut.of(cancelled)


@router.get("/{job_id}/events", response_class=EventSourceResponse)
async def job_events(
    job_id: UUID, who: PrincipalDep, session: SessionDep, request: Request
) -> EventSourceResponse:
    if await jobs.get(session, who, job_id) is None:
        raise HTTPException(404, "No such job.")

    async def events() -> AsyncIterator[dict[str, str]]:
        last = ""
        while True:
            async with request.app.state.sessions() as fresh:
                job = await jobs.get(fresh, who, job_id)
            if job is None:
                return
            data = JobOut.of(job).model_dump_json(by_alias=True)
            if data != last:
                yield {"event": "job", "data": data}
                last = data
            if job.status in jobs.TERMINAL:
                return
            await asyncio.sleep(SSE_POLL_S)

    return EventSourceResponse(events())
