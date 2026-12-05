import { ListChecksIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isJobActive } from '@/entities/job/job'
import type { Job } from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useJobs } from '../api'
import { JobCard } from './JobCard'

export function JobsPage() {
  const { t } = useTranslation('jobs')
  return (
    <div className="max-w-3xl">
      <PageHeader title={t('title')} description={t('description')} />
      <QueryView query={useJobs()}>
        {(jobs) =>
          jobs.length === 0 ? (
            <EmptyState icon={ListChecksIcon} title={t('emptyTitle')}>
              {t('emptyBody')}
            </EmptyState>
          ) : (
            <div className="space-y-4">
              <Group title={t('running')} jobs={jobs.filter((j) => isJobActive(j.status))} />
              <Group title={t('finished')} jobs={jobs.filter((j) => !isJobActive(j.status))} />
            </div>
          )
        }
      </QueryView>
    </div>
  )
}

function Group({ title, jobs }: { title: string; jobs: readonly Job[] }) {
  if (jobs.length === 0) return null
  return (
    <Panel title={title} flush>
      <ul className="divide-y border-t">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </ul>
    </Panel>
  )
}
