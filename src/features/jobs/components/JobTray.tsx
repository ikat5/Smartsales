import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { LoaderCircleIcon, ListChecksIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { isJobActive, isJobSuccess, useJob, useJobTray } from '@/entities/job/job'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button, buttonVariants } from '@/shared/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/shared/ui/popover'
import { useActiveJobs } from '../api'
import { JobCard } from './JobCard'

/** Polls even while the tray is closed, so results refresh the page the person is on. */
function JobWatcher({ id }: { id: string }) {
  const client = useQueryClient()
  const { t } = useTranslation('jobs')
  const { data: job } = useJob(id)
  const wasActive = useRef(false)
  const status = job?.status
  useEffect(() => {
    if (!status) return
    if (isJobActive(status)) wasActive.current = true
    else if (wasActive.current) {
      wasActive.current = false
      if (isJobSuccess(status)) void client.invalidateQueries()
    }
  }, [client, status])
  return job ? (
    <span className="sr-only" role="status">
      {!isJobActive(job.status) && `${t(`kind.${job.kind}`)}: ${t(`status.${job.status}`)}`}
    </span>
  ) : null
}

function TrayItem({ id }: { id: string }) {
  const { data: job } = useJob(id)
  const { dismiss, setOpen } = useJobTray()
  return job ? (
    <JobCard job={job} onDismiss={() => dismiss(id)} onNavigate={() => setOpen(false)} />
  ) : null
}

export function JobTray() {
  const { t } = useTranslation('jobs')
  const f = useFormat()
  const { open, setOpen, ids, adopt } = useJobTray()
  const active = useActiveJobs()
  useEffect(() => {
    if (active.data) adopt(active.data)
  }, [active.data, adopt])
  const { refetch } = active
  useEffect(() => {
    void refetch()
  }, [ids.length, refetch])
  const running = active.data?.filter((j) => isJobActive(j.status)).length ?? 0
  const label = running > 0 ? t('trayCount', { n: f.number(running) }) : t('tray')

  return (
    <>
      {ids.map((id) => (
        <JobWatcher key={id} id={id} />
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={label} />}>
          {running > 0 ? (
            <LoaderCircleIcon className="animate-spin text-primary" />
          ) : (
            <ListChecksIcon />
          )}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-88 gap-0 p-0">
          <PopoverTitle className="border-b px-3 py-2">{t('tray')}</PopoverTitle>
          {ids.length === 0 ? (
            <p className="px-3 py-6 text-center text-muted-foreground">{t('trayEmpty')}</p>
          ) : (
            <ul className="max-h-96 divide-y overflow-y-auto">
              {ids.map((id) => (
                <TrayItem key={id} id={id} />
              ))}
            </ul>
          )}
          <div className="border-t p-2">
            <Link
              to="/jobs"
              onClick={() => setOpen(false)}
              className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'w-full' })}
            >
              {t('seeAll')}
            </Link>
          </div>
        </PopoverContent>
      </Popover>
    </>
  )
}
