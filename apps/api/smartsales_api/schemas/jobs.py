from typing import Any
from uuid import UUID

from smartsales_api.db.models import Job
from smartsales_api.schemas.common import Schema


class JobError(Schema):
    title: str
    detail: str


class JobOut(Schema):
    id: UUID
    kind: str
    status: str
    progress: float
    stage: str | None
    result_ref: dict[str, Any] | None
    error: JobError | None
    cancellable: bool

    @classmethod
    def of(cls, job: Job) -> "JobOut":
        return cls(
            id=job.id,
            kind=job.kind,
            status=job.status,
            progress=job.progress,
            stage=job.stage,
            result_ref=job.result_ref,
            error=JobError(**job.error) if job.error else None,
            cancellable=job.status in ("queued", "running"),
        )
