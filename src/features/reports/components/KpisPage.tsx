import { CircleCheckIcon, CircleDashedIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { KpiKey, KpiSeries } from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { useFormat, type Format } from '@/shared/i18n/useFormat'
import { useKpis } from '../api'
import { goalMet, KPI_GROUPS } from '../model'
import { Sparkline } from './Sparkline'

function formatKpi(f: Format, key: KpiKey, value: number): string {
  switch (key) {
    case 'travel_minutes':
      return f.duration(value)
    case 'mae_m1':
    case 'mae_m2':
    case 'unexplained_overrides':
      return f.number(value, { maximumFractionDigits: 0 })
    case 'bias_m1':
    case 'bias_m2':
      return value === 0
        ? f.percent(0)
        : f.signed(value, { style: 'percent', maximumFractionDigits: 1 })
    default:
      return f.percent(value)
  }
}

export function KpisPage() {
  const { t } = useTranslation('reports')
  return (
    <>
      <PageHeader title={t('kpis.title')} description={t('kpis.description')} />
      <QueryView query={useKpis()}>
        {(all) => (
          <div className="space-y-6">
            {(Object.keys(KPI_GROUPS) as (keyof typeof KPI_GROUPS)[]).map((g) => {
              const series = KPI_GROUPS[g].flatMap((key) => all.find((s) => s.key === key) ?? [])
              return (
                <section key={g} aria-labelledby={`group-${g}`}>
                  <h2 id={`group-${g}`} className="font-semibold">
                    {t(`kpis.group.${g}`)}
                  </h2>
                  <p className="mb-2 text-xs text-muted-foreground">{t(`kpis.groupHelp.${g}`)}</p>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {series.map((s) => (
                      <Card key={s.key} series={s} />
                    ))}
                  </div>
                  <SeriesTable series={series} />
                </section>
              )
            })}
          </div>
        )}
      </QueryView>
    </>
  )
}

function Card({ series }: { series: KpiSeries }) {
  const { t } = useTranslation('reports')
  const f = useFormat()
  const { key, points, goal, better } = series
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last) return null
  const text = (v: number) => formatKpi(f, key, v)
  const name = t(`kpis.key.${key}`)
  const met = goalMet(series, last.value)
  const goalText = goal === undefined ? '' : text(goal)
  return (
    <section className="flex flex-col rounded-md border bg-card p-4">
      <h3 className="text-sm font-medium">{name}</h3>
      <p className="mt-1 text-2xl font-semibold">{text(last.value)}</p>
      <p className="mb-2 text-xs text-muted-foreground">
        {t('kpis.since', { before: text(first.value), month: f.period(first.period) })}
      </p>
      <div className="mt-auto">
        <Sparkline
          values={points.map((p) => p.value)}
          goal={goal}
          label={t('kpis.chart', {
            name,
            from: text(first.value),
            first: f.period(first.period),
            to: text(last.value),
            last: f.period(last.period),
          })}
          pointLabel={(i) => {
            const p = points[i]
            return p ? `${f.period(p.period)}: ${text(p.value)}` : ''
          }}
        />
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {met !== null && (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              {met ? (
                <CircleCheckIcon aria-hidden className="size-3.5 text-success" />
              ) : (
                <CircleDashedIcon aria-hidden className="size-3.5 text-warning" />
              )}
              {t(met ? 'kpis.met' : 'kpis.notMet')}
            </span>
          )}
          {goal !== undefined && better !== 'target' && t('kpis.goal', { goal: goalText })}
          <span>{t(`kpis.better.${better}`, { goal: goalText })}</span>
        </p>
      </div>
    </section>
  )
}

function SeriesTable({ series }: { series: readonly KpiSeries[] }) {
  const { t } = useTranslation(['reports', 'common'])
  const f = useFormat()
  const months = series[0]?.points ?? []
  return (
    <details className="mt-2">
      <summary className="w-fit cursor-pointer text-xs text-primary underline underline-offset-4">
        {t('common:showTable')}
      </summary>
      <div
        role="region"
        aria-label={t('common:showTable')}
        tabIndex={0}
        className="mt-2 overflow-x-auto rounded-md border bg-card px-4 py-2"
      >
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th scope="col" className="py-1 pr-4 text-left font-medium">
                {t('kpis.month')}
              </th>
              {months.map((p) => (
                <th
                  key={p.period.start}
                  scope="col"
                  className="px-2 py-1 text-right font-medium whitespace-nowrap"
                >
                  {f.period(p.period)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.key} className="border-t">
                <th scope="row" className="py-1 pr-4 text-left font-normal">
                  {t(`kpis.key.${s.key}`)}
                </th>
                {s.points.map((p) => (
                  <td key={p.period.start} className="px-2 py-1 text-right whitespace-nowrap">
                    {formatKpi(f, s.key, p.value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
