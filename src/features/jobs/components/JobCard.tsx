import { Link } from '@tanstack/react-router'
import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isJobActive, isJobSuccess } from '@/entities/job/job'
import { Can } from '@/entities/session/PermissionGate'
import type { Job } from '@/shared/api/generated/model'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button, buttonVariants } from '@/shared/ui/button'
import { useCancelJob } from '../api'
import { JOB_TONE, resultLink } from '../model'

export function JobProgress({ job }: { job: Job }) {
  const { t, i18n } = useTranslation('jobs')
  const f = useFormat()
  const stageKey = `stage.${job.stage}`
  const stage =
    job.stage &&
    (i18n.exists(stageKey, { ns: 'jobs' }) ? t(stageKey as 'stage.reading') : job.stage)
  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-label={t(`kind.${job.kind}`)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={job.progress}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full bg-primary transition-[width] duration-500"
          style={{ width: `${job.progress}%` }}
        />
      </div>
      <p className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span>{stage}</span>
        <span className="tabular-nums">
          {f.percent(job.progress / 100)}
          {job.etaSeconds !== undefined &&
            job.status === 'running' &&
            ` · ${t('eta', { n: f.number(job.etaSeconds) })}`}
        </span>
      </p>
    </div>
  )
}

export function JobCard({
  job,
  onDismiss,
  onNavigate,
}: {
  job: Job
  onDismiss?: () => void
  onNavigate?: () => void
}) {
  const { t } = useTranslation('jobs')
  const cancel = useCancelJob()
  const link = resultLink(job)
  return (
    <li className="space-y-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t(`kind.${job.kind}`)}</span>
        <span className="flex items-center gap-1">
          <StatusPill tone={JOB_TONE[job.status]}>{t(`status.${job.status}`)}</StatusPill>
          {onDismiss && !isJobActive(job.status) && (
            <Button variant="ghost" size="icon-xs" aria-label={t('dismiss')} onClick={onDismiss}>
              <XIcon />
            </Button>
          )}
        </span>
      </div>
      {isJobActive(job.status) && <JobProgress job={job} />}
      {job.status === 'succeeded_with_fallback' && (
        <p className="rounded-md bg-warning-surface p-2 text-xs text-warning">
          {t('fallbackWarning')}
        </p>
      )}
      {job.status === 'cancelled' && (
        <p className="text-xs text-muted-foreground">{t('cancelledNote')}</p>
      )}
      {job.error && (
        <p className="text-xs text-destructive">
          {job.error.title}. {job.error.detail}
        </p>
      )}
      <div className="flex gap-2">
        {job.cancellable && (
          <Can permission="job.cancel" otherwise="disable">
            <Button
              variant="outline"
              size="sm"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate({ jobId: job.id })}
            >
              {t('cancel')}
            </Button>
          </Can>
        )}
        {isJobSuccess(job.status) && link && (
          <Link
            {...link}
            onClick={onNavigate}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('openResult')}
          </Link>
        )}
      </div>
    </li>
  )
}
