import type { AuditEntity, Job, JobKind, JobStatus } from '@/shared/api/generated/model'
import { nextId } from '../fixtures/db'
import { scenarioIs } from '../scenarios'

const DURATION_MS = 10_000
const CANCEL_MS = 1500

const STAGES: Record<JobKind, string[]> = {
  import: ['reading', 'checking', 'saving'],
  clean: ['reading', 'checking', 'matching'],
  forecast: ['loading_sales', 'training', 'scoring'],
  allocate: ['estimating', 'balancing', 'saving'],
  optimize_routes: ['grouping', 'routing', 'checking'],
  export: ['collecting', 'writing'],
  network: ['solving'],
  trucks: ['solving'],
}

interface Record_ {
  id: string
  kind: JobKind
  startedAt: number
  cancelledAt?: number
  resultRef?: AuditEntity
  onDone?: () => void
  settled: boolean
  fixed?: Job
}

const records: Record_[] = [
  {
    id: 'job-3',
    kind: 'optimize_routes',
    startedAt: 0,
    settled: true,
    fixed: {
      id: 'job-3',
      kind: 'optimize_routes',
      status: 'succeeded_with_fallback',
      progress: 100,
      cancellable: false,
      resultRef: { type: 'beats', id: 'beats' },
    },
  },
  {
    id: 'job-2',
    kind: 'forecast',
    startedAt: 0,
    settled: true,
    fixed: {
      id: 'job-2',
      kind: 'forecast',
      status: 'succeeded',
      progress: 100,
      cancellable: false,
      resultRef: { type: 'forecast', id: 'forecast' },
    },
  },
  {
    id: 'job-1',
    kind: 'import',
    startedAt: 0,
    settled: true,
    fixed: {
      id: 'job-1',
      kind: 'import',
      status: 'failed',
      progress: 37,
      cancellable: false,
      error: {
        title: 'File could not be read',
        detail: 'The file ended in the middle of row 18,204. Export it again and retry.',
      },
    },
  },
]

export function startJob(
  kind: JobKind,
  options: { resultRef?: AuditEntity; onDone?: () => void } = {},
): { jobId: string } {
  const id = nextId('job')
  records.unshift({ id, kind, startedAt: Date.now(), settled: false, ...options })
  return { jobId: id }
}

function view(r: Record_): Job {
  if (r.fixed) return r.fixed
  const now = Date.now()
  const elapsed = (r.cancelledAt ?? now) - r.startedAt
  const progress = Math.min(100, Math.round((elapsed / DURATION_MS) * 100))
  const stages = STAGES[r.kind]
  const stage = stages[Math.min(stages.length - 1, Math.floor((progress / 100) * stages.length))]
  if (scenarioIs('job_cancelled') && !r.cancelledAt && progress >= 50) r.cancelledAt = now

  let status: JobStatus = elapsed < 800 ? 'queued' : 'running'
  if (r.cancelledAt) status = now - r.cancelledAt < CANCEL_MS ? 'cancelling' : 'cancelled'
  else if (progress >= 100) {
    status =
      scenarioIs('job_fallback') && r.kind !== 'clean' && r.kind !== 'import'
        ? 'succeeded_with_fallback'
        : 'succeeded'
  }
  const done = status.startsWith('succeeded')
  if (done && !r.settled) {
    r.settled = true
    r.onDone?.()
  }
  return {
    id: r.id,
    kind: r.kind,
    status,
    progress,
    cancellable: status === 'queued' || status === 'running',
    ...(!done &&
      status !== 'cancelled' && { stage, etaSeconds: Math.ceil((DURATION_MS - elapsed) / 1000) }),
    ...(done && r.resultRef && { resultRef: r.resultRef }),
  }
}

export const isActive = (j: Job) => ['queued', 'running', 'cancelling'].includes(j.status)
export const allJobs = () => records.map(view)
export function getJob(id: string): Job | undefined {
  const r = records.find((x) => x.id === id)
  return r && view(r)
}

export function cancelJob(id: string): Job | undefined {
  const r = records.find((x) => x.id === id)
  if (r && view(r).cancellable) r.cancelledAt = Date.now()
  return r && view(r)
}
