import type { JobOut } from '@/shared/api/generated/backend/model'
import type { Job, JobKind, JobStatus } from '@/shared/api/generated/model'

/**
 * The backend's result reference is {kind} or {planId}; the screens link by type and id.
 * Kind and status are the same names on both sides (checked by the backend's CHECK constraints).
 */
export function toJob(j: JobOut): Job {
  const planId = typeof j.resultRef?.planId === 'string' ? j.resultRef.planId : undefined
  return {
    id: j.id,
    kind: j.kind as JobKind,
    status: j.status as JobStatus,
    progress: j.progress,
    cancellable: j.cancellable,
    ...(j.stage ? { stage: j.stage } : {}),
    ...(j.error ? { error: j.error } : {}),
    ...(j.resultRef ? { resultRef: { type: j.kind, id: planId ?? '' } } : {}),
  }
}
