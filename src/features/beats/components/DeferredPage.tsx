import { useTranslation } from 'react-i18next'
import type { DeferredVisit } from '@/shared/api/generated/backend/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { useDeferredRows } from '../api'

// Monday is weekday 0 in the planner, as in Python's date.weekday().
const MONDAY = new Date(Date.UTC(2024, 0, 1))

export function DeferredPage() {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const { query, source } = useDeferredRows()
  const weekday = (n: number) =>
    f.date(new Date(MONDAY.getTime() + n * 86_400_000).toISOString().slice(0, 10), {
      weekday: 'long',
    })
  const columns: Column<DeferredVisit>[] = [
    { id: 'territory', header: t('territory'), width: 240, cell: (r) => r.territory },
    { id: 'day', header: t('day'), width: 130, cell: (r) => weekday(r.weekday) },
    { id: 'shop', header: t('shop'), width: 130, cell: (r) => r.shopCode },
    { id: 'reason', header: t('reason'), width: 260, cell: (r) => r.reason.replaceAll('_', ' ') },
  ]
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('deferredTitle')}
        description={t('deferredDescription', { n: f.number(query.data?.total ?? 0) })}
      />
      <DataTable
        label={t('deferredTitle')}
        columns={columns}
        source={source}
        getRowId={(r) => `${r.territory}-${r.weekday}-${r.shopCode}`}
        rowName={(r) => r.shopCode}
      />
    </div>
  )
}
