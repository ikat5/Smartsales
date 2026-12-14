import { UserRoundXIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '@/shared/api/http'
import { Figure } from '@/shared/components/Figure'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { useMyToday } from '../api'
import { BeatView } from './DayPage'

/** The signed-in salesman's beat for today and the month target. */
export function TodayPage() {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const query = useMyToday()
  if (query.error instanceof ApiError && query.error.status === 404) {
    return <EmptyState icon={UserRoundXIcon} title={t('notSalesman')} />
  }
  return (
    <QueryView query={query}>
      {(view) => (
        <div className="space-y-4">
          <PageHeader
            title={t('todayTitle', { name: view.salesman })}
            description={f.date(view.date, { weekday: 'long', day: 'numeric', month: 'long' })}
          />
          {view.note && <p className="rounded-md border bg-muted/40 p-3 text-sm">{view.note}</p>}
          {view.monthTarget && (
            <KpiCard title={t('monthTarget')}>
              <Figure m={view.monthTarget} />
            </KpiCard>
          )}
          {view.beat ? (
            <BeatView beat={view.beat} territory={view.territories[0]} />
          ) : (
            <EmptyState title={t('noBeatTitle')}>{t('noBeat')}</EmptyState>
          )}
        </div>
      )}
    </QueryView>
  )
}
