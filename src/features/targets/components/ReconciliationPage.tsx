import { TriangleAlertIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelection } from '@/entities/plan/selection'
import type { Reconciliation, ReconciliationRow } from '@/shared/api/generated/model'
import { KpiCard } from '@/shared/components/KpiCard'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert'
import { Label } from '@/shared/ui/label'
import { Switch } from '@/shared/ui/switch'
import { useReconciliation } from '../api'

interface ReconciliationPageProps {
  onlyInfeasible: boolean
  onOnlyInfeasible: (on: boolean) => void
  onTerritory: (id: string) => void
}

export function ReconciliationPage(props: ReconciliationPageProps) {
  const { t } = useTranslation('targets')
  const f = useFormat()
  const selection = useSelection()
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('reconciliation.title')}
        description={t('reconciliation.description', {
          month: f.period(monthPeriod(selection.month)),
        })}
      />
      <QueryView query={useReconciliation(selection)}>
        {(data) => <View data={data} {...props} />}
      </QueryView>
    </div>
  )
}

function View({
  data,
  onlyInfeasible,
  onOnlyInfeasible,
  onTerritory,
}: ReconciliationPageProps & { data: Reconciliation }) {
  const { t } = useTranslation('targets')
  const f = useFormat()
  const infeasible = data.rows.filter((r) => !r.feasible)
  const share = data.gap / Math.max(1, data.bottomUp.value)
  const columns = useMemo(
    (): Column<ReconciliationRow>[] => [
      {
        id: 'territory',
        header: t('territory'),
        cell: (r) => <span className="font-medium">{r.territory.name}</span>,
        width: 180,
      },
      {
        id: 'planned',
        header: t('reconciliation.planned'),
        cell: (r) => <NumberWithMeta {...r.planned} variant="cell" />,
        width: 170,
        align: 'end',
      },
      {
        id: 'bottomUp',
        header: t('reconciliation.bottomUp'),
        cell: (r) => <NumberWithMeta {...r.bottomUp} variant="cell" />,
        width: 170,
        align: 'end',
      },
      {
        id: 'gap',
        header: <span title={t('reconciliation.gapHelp')}>{t('reconciliation.gap')}</span>,
        width: 150,
        align: 'end',
        cell: (r) => (
          <>
            {f.signed(r.gap)}{' '}
            <span className="text-xs text-muted-foreground">
              (
              {f.signed(r.gap / Math.max(1, r.bottomUp.value), {
                style: 'percent',
                maximumFractionDigits: 1,
              })}
              )
            </span>
          </>
        ),
      },
      {
        id: 'feasible',
        header: t('reconciliation.status'),
        width: 210,
        cell: (r) =>
          r.feasible ? (
            t('reconciliation.ok')
          ) : (
            <StatusPill tone="warning">
              <TriangleAlertIcon aria-hidden className="size-3.5" />
              {t(`reconciliation.reason.${r.infeasibleReason ?? 'shift_capacity'}`)}
            </StatusPill>
          ),
      },
    ],
    [t, f],
  )
  return (
    <>
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <KpiCard title={t('reconciliation.planned')}>
          <NumberWithMeta {...data.planned} />
        </KpiCard>
        <KpiCard title={t('reconciliation.bottomUp')}>
          <NumberWithMeta {...data.bottomUp} />
        </KpiCard>
        <KpiCard title={t('reconciliation.gap')}>
          <p className="text-2xl font-semibold tabular-nums">
            {f.signed(data.gap)}{' '}
            <span className="text-sm font-normal text-muted-foreground">
              {t('reconciliation.units')}
            </span>
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t('reconciliation.gapHelp')},{' '}
            {f.signed(share, { style: 'percent', maximumFractionDigits: 1 })}.{' '}
            {Math.abs(share) < 0.001
              ? t('reconciliation.even')
              : t(data.gap > 0 ? 'reconciliation.above' : 'reconciliation.below')}
          </p>
        </KpiCard>
      </div>
      {infeasible.length > 0 && (
        <Alert className="mb-4 border-warning/40 bg-warning-surface">
          <TriangleAlertIcon />
          <AlertTitle>
            {t('reconciliation.infeasible', { n: f.number(infeasible.length) })}
          </AlertTitle>
          <AlertDescription className="text-foreground">
            {t('reconciliation.infeasibleHelp')}
          </AlertDescription>
        </Alert>
      )}
      <div className="mb-2 flex items-center gap-2">
        <Switch id="only-infeasible" checked={onlyInfeasible} onCheckedChange={onOnlyInfeasible} />
        <Label htmlFor="only-infeasible">{t('reconciliation.onlyInfeasible')}</Label>
      </div>
      <DataTable
        label={t('reconciliation.title')}
        columns={columns}
        source={localRows(onlyInfeasible ? infeasible : data.rows)}
        getRowId={(r) => r.territory.id}
        rowName={(r) => r.territory.name}
        onOpenRow={(r) => onTerritory(r.territory.id)}
        className="min-h-80 flex-1"
      />
    </>
  )
}
