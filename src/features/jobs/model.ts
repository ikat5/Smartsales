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
export function resultLink({ resultRef }: Job): LinkProps | null {
  switch (resultRef?.type) {
    case 'upload':
      return { to: '/data/uploads/$uploadId', params: { uploadId: resultRef.id } }
    case 'beats':
      return { to: '/beats/calendar' }
    case 'territories':
      return { to: '/territories' }
    case 'targets':
      return { to: '/targets' }
    case 'forecast':
      return { to: '/forecast' }
    case 'export':
      return { to: '/exports' }
    default:
      return null
  }
}
