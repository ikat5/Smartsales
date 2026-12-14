import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { PlanStatusPill } from '@/entities/plan/plan'
import type { Overview } from '@/shared/api/generated/backend/model'
import { SimpleChart } from '@/shared/charts/SimpleChart'
import { Figure, toPeriod } from '@/shared/components/Figure'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { useOverview } from '../api'

export function DashboardPage() {
  const { t } = useTranslation('dashboard')
  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <QueryView query={useOverview()}>{(o) => <Content o={o} />}</QueryView>
    </div>
  )
}

function Count({ title, value, to }: { title: string; value: number; to: string }) {
  const f = useFormat()
  return (
    <KpiCard title={title}>
      <Link to={to} className="text-2xl font-semibold tabular-nums hover:underline">
        {f.number(value)}
      </Link>
    </KpiCard>
  )
}

function Content({ o }: { o: Overview }) {
  const { t } = useTranslation('dashboard')
  const f = useFormat()
  return (
    <>
      {o.planId && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t('plan')}:</span>
          <Link
            to="/plans/$planId/approve"
            params={{ planId: o.planId }}
            className="font-medium text-primary hover:underline"
          >
            {o.planName}
          </Link>
          {o.planStatus && <PlanStatusPill status={o.planStatus} />}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <KpiCard title={t('target')}>
          {o.totalTarget ? <Figure m={o.totalTarget} /> : <p>{t('noTargets')}</p>}
        </KpiCard>
        {o.forecastPlanMonth && (
          <KpiCard title={t('forecast')} footer={<p className="text-xs">{t('forecastNote')}</p>}>
            <Figure m={o.forecastPlanMonth} />
          </KpiCard>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Count title={t('shops')} value={o.shopsWithTarget} to="/targets" />
        <Count title={t('flagged')} value={o.flaggedSalesmen} to="/reports/fairness" />
        <Count title={t('deferred')} value={o.deferredVisits} to="/beats/deferred" />
        <Count title={t('waiting')} value={o.plansAwaitingApproval} to="/plans" />
      </div>
      {o.forecastTrend.length > 0 && (
        <Panel title={t('trendTitle')} description={t('trendDescription')}>
          <SimpleChart
            label={t('trendTitle')}
            categories={o.forecastTrend.map((m) => f.period(toPeriod(m.period)))}
            series={[
              {
                name: t('forecast'),
                numberType: 'forecast',
                data: o.forecastTrend.map((m) => m.value),
              },
            ]}
            format={(v) => f.number(v, { notation: 'compact', maximumFractionDigits: 1 })}
          />
        </Panel>
      )}
    </>
  )
}
