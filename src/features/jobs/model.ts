import type { LinkProps } from '@tanstack/react-router'
import type { Job, JobStatus } from '@/shared/api/generated/model'
import type { Tone } from '@/shared/components/StatusPill'

export const JOB_TONE: Record<JobStatus, Tone> = {
  queued: 'neutral',
  running: 'info',
  cancelling: 'warning',
  cancelled: 'neutral',
  failed: 'danger',
  succeeded: 'success',
  succeeded_with_fallback: 'warning',
}

/** Where the result of a finished job can be seen. */
export function resultLink({ kind, status, resultRef }: Job): LinkProps | null {
  if (status !== 'succeeded' && status !== 'succeeded_with_fallback') return null
  switch (kind) {
    case 'allocate':
      return resultRef?.id
        ? { to: '/plans/$planId/approve', params: { planId: resultRef.id } }
        : { to: '/plans' }
    case 'optimize_routes':
      return { to: '/beats/calendar' }
    case 'forecast':
      return { to: '/forecast' }
    case 'network':
      return { to: '/network' }
    case 'trucks':
      return { to: '/trucks' }
    default:
      return null
  }
}
