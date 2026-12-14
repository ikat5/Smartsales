import { useTranslation } from 'react-i18next'
import type { CompareMetric } from '@/shared/api/generated/backend/model'
import { CompareCard } from '@/shared/components/CompareCard'
import { Details } from '@/shared/components/Details'
import { Figure } from '@/shared/components/Figure'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { PlainTable } from '@/shared/table/PlainTable'
import { useBeatMetrics } from '../api'

/** The measures a sales manager reads first; the rest stay folded under details. */
const MAIN = {
  km_per_day: { better: 'lower', unit: 'km', digits: 1 },
  shops_per_day: { better: 'higher', unit: 'shopsUnit', digits: 1 },
  visited_at_required_frequency_pct: { better: 'higher', unit: '%', digits: 0 },
  cost_per_visit_bdt: { better: 'lower', unit: 'BDT', digits: 0 },
  worst_day_minutes: { better: 'lower', unit: 'minutesUnit', digits: 0 },
  salesmen: { better: 'lower', unit: 'peopleUnit', digits: 0 },
} as const
type MainKey = keyof typeof MAIN

export function WorkloadPage() {
  const { t } = useTranslation('beats')
  return (
    <div className="space-y-4">
      <PageHeader title={t('workloadTitle')} description={t('workloadDescription')} />
      <QueryView query={useBeatMetrics()}>{(rows) => <Content rows={rows} />}</QueryView>
    </div>
  )
}

function Content({ rows }: { rows: CompareMetric[] }) {
  const { t } = useTranslation('beats')
  const main = rows.filter((r): r is CompareMetric & { metric: MainKey } => r.metric in MAIN)
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {main.map((r) => {
          const c = MAIN[r.metric]
          return (
            <CompareCard
              key={r.metric}
              title={t(`metrics.${r.metric}`)}
              before={r.today.value}
              after={r.plan.value}
              unit={c.unit.endsWith('Unit') ? t(c.unit as 'shopsUnit') : c.unit}
              better={c.better}
              digits={c.digits}
            />
          )
        })}
      </div>
      <Details title={t('allMeasures')}>
        <PlainTable
          label={t('allMeasures')}
          rows={rows}
          getRowId={(r) => r.metric}
          columns={[
            { id: 'metric', header: t('metric'), cell: (r) => r.metric.replaceAll('_', ' ') },
            {
              id: 'today',
              header: t('today'),
              align: 'end',
              cell: (r) => <Figure m={r.today} variant="cell" />,
            },
            {
              id: 'plan',
              header: t('plan'),
              align: 'end',
              cell: (r) => <Figure m={r.plan} variant="cell" />,
            },
          ]}
        />
      </Details>
    </>
  )
}
