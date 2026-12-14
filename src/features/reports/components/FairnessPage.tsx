import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelection } from '@/entities/plan/selection'
import type { FairnessRow } from '@/shared/api/generated/backend/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { StatusPill } from '@/shared/components/StatusPill'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { usePlanFairness } from '../api'

type Show = 'flagged' | 'all'

/** Each salesman's target against the potential of their shops, as a ratio to the average. */
export function FairnessPage() {
  const { t } = useTranslation('reports')
  const { planVersionId } = useSelection()
  const [show, setShow] = useState<Show>('flagged')
  const query = usePlanFairness(planVersionId)
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('fairnessTitle')}
        description={t('fairnessDescription')}
        actions={
          <ToggleGroup
            variant="outline"
            value={[show]}
            onValueChange={([v]) => v && setShow(v as Show)}
            aria-label={t('show')}
          >
            <ToggleGroupItem value="flagged">{t('flaggedOnly')}</ToggleGroupItem>
            <ToggleGroupItem value="all">{t('everyone')}</ToggleGroupItem>
          </ToggleGroup>
        }
      />
      {planVersionId === '' ? (
        <EmptyState title={t('noPlan')} />
      ) : (
        <QueryView query={query}>
          {(rows) => <Table rows={show === 'all' ? rows : rows.filter((r) => r.flag !== '')} />}
        </QueryView>
      )}
    </div>
  )
}

function Table({ rows }: { rows: FairnessRow[] }) {
  const { t } = useTranslation('reports')
  const f = useFormat()
  const sorted = [...rows].sort(
    (a, b) => Math.abs(b.ratioToAverage - 1) - Math.abs(a.ratioToAverage - 1),
  )
  const columns: Column<FairnessRow>[] = [
    {
      id: 'salesman',
      header: t('salesman'),
      width: 220,
      cell: (r) => <span className="font-medium">{r.salesman}</span>,
    },
    { id: 'area', header: t('area'), width: 220, cell: (r) => r.area },
    { id: 'district', header: t('district'), width: 140, cell: (r) => f.district(r.district) },
    {
      id: 'target',
      header: t('targetPieces'),
      width: 130,
      align: 'end',
      cell: (r) => f.number(r.targetUnits, { maximumFractionDigits: 0 }),
    },
    {
      id: 'potential',
      header: t('potential'),
      width: 120,
      align: 'end',
      cell: (r) => f.number(r.potential, { maximumFractionDigits: 2 }),
    },
    {
      id: 'ratio',
      header: t('ratio'),
      width: 130,
      align: 'end',
      cell: (r) => f.number(r.ratioToAverage, { maximumFractionDigits: 2 }),
    },
    {
      id: 'flag',
      header: t('verdict'),
      width: 130,
      cell: (r) =>
        r.flag === 'above' ? (
          <StatusPill tone="warning">{t('above')}</StatusPill>
        ) : r.flag === 'below' ? (
          <StatusPill tone="info">{t('below')}</StatusPill>
        ) : (
          <StatusPill tone="success">{t('fair')}</StatusPill>
        ),
    },
  ]
  return (
    <DataTable
      label={t('fairnessTitle')}
      columns={columns}
      source={localRows(sorted)}
      getRowId={(r) => `${r.salesman}-${r.district}`}
      rowName={(r) => r.salesman}
    />
  )
}
