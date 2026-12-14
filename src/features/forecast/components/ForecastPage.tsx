import { RefreshCwIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCan, useConfig } from '@/entities/session/session'
import { useCatalogue } from '@/entities/product/product'
import { SimpleChart } from '@/shared/charts/SimpleChart'
import { Details } from '@/shared/components/Details'
import { FilterBar, SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { PlainTable } from '@/shared/table/PlainTable'
import { Button } from '@/shared/ui/button'
import { useDistrictMap, useDrivers, useForecastRows, useLeaderboard, useRunForecast } from '../api'
import { byMonth, SCENARIOS, type ForecastSearch } from '../model'

interface ForecastPageProps {
  search: ForecastSearch
  onSearch: (next: ForecastSearch) => void
}

export function ForecastPage({ search, onSearch }: ForecastPageProps) {
  const { t } = useTranslation('forecast')
  const f = useFormat()
  const can = useCan()
  const run = useRunForecast()
  const { districts } = useConfig()
  const products = useCatalogue().data ?? []
  const product = search.product ?? products[0]?.skuNo ?? 1
  const scenario = search.scenario ?? 'normal'
  const set = (change: Partial<ForecastSearch>) => onSearch({ ...search, ...change })
  const rows = useForecastRows(product, search.district, scenario)
  const months = rows.data ? byMonth(rows.data.items) : []
  const firstMonth = months[0]?.month
  const unit = rows.data?.items[0]?.demand.unit ?? ''
  const monthLabel = (iso: string) => f.period(monthPeriod(iso.slice(0, 7)))

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          can('production.edit') && (
            <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
              <RefreshCwIcon />
              {t('run')}
            </Button>
          )
        }
      />
      <FilterBar
        active={search.district !== undefined}
        onClear={() => set({ district: undefined })}
      >
        <SelectFilter
          label={t('product')}
          value={String(product)}
          onChange={(p) => set({ product: p ? Number(p) : undefined })}
          options={products.map((p) => ({ value: String(p.skuNo), label: p.name }))}
        />
        <SelectFilter
          label={t('district')}
          value={search.district}
          onChange={(district) => set({ district })}
          options={districts.map((d) => ({ value: d, label: f.district(d) }))}
        />
        <SelectFilter
          label={t('scenario')}
          value={scenario}
          onChange={(s) => set({ scenario: s })}
          options={SCENARIOS.map((s) => ({ value: s, label: t(`scenarios.${s}`) }))}
        />
      </FilterBar>
      <Panel
        title={
          search.district
            ? t('oneDistrict', { district: f.district(search.district) })
            : t('allDistricts')
        }
        description={search.district ? t('rangeNote') : t('sumNote')}
      >
        <QueryView query={rows}>
          {() =>
            months.length === 0 ? (
              <p className="text-muted-foreground">{t('none')}</p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
                <SimpleChart
                  label={t('chartLabel')}
                  categories={months.map((m) => monthLabel(m.month))}
                  series={[
                    { name: t('p50'), numberType: 'forecast', data: months.map((m) => m.p50) },
                    ...(months.some((m) => m.p10 !== undefined)
                      ? [
                          { name: t('p10'), data: months.map((m) => m.p10 ?? null) },
                          { name: t('p90'), data: months.map((m) => m.p90 ?? null) },
                        ]
                      : []),
                  ]}
                  format={(v) => f.number(v, { notation: 'compact', maximumFractionDigits: 1 })}
                />
                <PlainTable
                  label={t('chartLabel')}
                  rows={months}
                  getRowId={(m) => m.month}
                  columns={[
                    { id: 'month', header: t('month'), cell: (m) => monthLabel(m.month) },
                    {
                      id: 'p50',
                      header: `${t('p50')} (${unit})`,
                      align: 'end',
                      cell: (m) => f.number(m.p50, { maximumFractionDigits: 0 }),
                    },
                    {
                      id: 'range',
                      header: t('range'),
                      align: 'end',
                      cell: (m) =>
                        m.p10 !== undefined && m.p90 !== undefined ? f.range(m.p10, m.p90) : '–',
                    },
                  ]}
                />
              </div>
            )
          }
        </QueryView>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <DistrictRanking product={product} month={firstMonth} scenario={scenario} />
        <Drivers
          product={product}
          district={search.district}
          month={firstMonth}
          scenario={scenario}
        />
      </div>
      <Leaderboard />
    </div>
  )
}

function DistrictRanking({
  product,
  month,
  scenario,
}: {
  product: number
  month: string | undefined
  scenario: ForecastSearch['scenario'] & string
}) {
  const { t } = useTranslation('forecast')
  const f = useFormat()
  const query = useDistrictMap(product, month, scenario)
  const top = [...(query.data ?? [])].sort((a, b) => b.value.value - a.value.value).slice(0, 12)
  return (
    <Panel title={t('ranking')} description={t('rankingNote')}>
      {month === undefined ? (
        <p className="text-muted-foreground">{t('none')}</p>
      ) : (
        <QueryView query={query}>
          {() => (
            <SimpleChart
              label={t('ranking')}
              horizontal
              categories={top.map((d) => f.district(d.district))}
              series={[
                {
                  name: t('p50'),
                  type: 'bar',
                  numberType: 'forecast',
                  data: top.map((d) => d.value.value),
                },
              ]}
              format={(v) => f.number(v, { notation: 'compact', maximumFractionDigits: 1 })}
              className="h-80"
            />
          )}
        </QueryView>
      )}
    </Panel>
  )
}

function Drivers({
  product,
  district,
  month,
  scenario,
}: {
  product: number
  district: string | undefined
  month: string | undefined
  scenario: ForecastSearch['scenario'] & string
}) {
  const { t } = useTranslation('forecast')
  const query = useDrivers(product, district, month, scenario)
  return (
    <Panel title={t('drivers')} description={t('driversNote')}>
      {district === undefined ? (
        <p className="text-muted-foreground">{t('pickDistrict')}</p>
      ) : (
        <QueryView query={query}>
          {(d) => (
            <div className="space-y-2 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                {d.texts.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
              {d.note && <p className="text-xs text-muted-foreground">{d.note}</p>}
              <p className="text-xs text-muted-foreground">
                {t('explained', { model: d.explainedModel, chosen: d.chosenModel })}
              </p>
            </div>
          )}
        </QueryView>
      )}
    </Panel>
  )
}

function Leaderboard() {
  const { t } = useTranslation('forecast')
  const f = useFormat()
  return (
    <Details title={t('leaderboard')}>
      <p className="text-sm text-muted-foreground">{t('leaderboardNote')}</p>
      <QueryView query={useLeaderboard()}>
        {(rows) => (
          <PlainTable
            label={t('leaderboard')}
            rows={rows.filter((r) => r.horizon === 1)}
            getRowId={(r) => `${r.dataset}-${r.horizon}-${r.model}`}
            columns={[
              {
                id: 'model',
                header: t('model'),
                cell: (r) => (
                  <span className={r.chosen ? 'font-semibold' : undefined}>
                    {r.model.replaceAll('_', ' ')}
                    {r.chosen && ` · ${t('chosen')}`}
                  </span>
                ),
              },
              {
                id: 'error',
                header: t('error'),
                align: 'end',
                cell: (r) => (r.wape === null || r.wape === undefined ? '–' : f.percent(r.wape)),
              },
            ]}
          />
        )}
      </QueryView>
    </Details>
  )
}
