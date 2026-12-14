import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfig } from '@/entities/session/session'
import { useCatalogue } from '@/entities/product/product'
import { SimpleChart } from '@/shared/charts/SimpleChart'
import { FilterBar, SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { SkeletonRows } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { PlainTable } from '@/shared/table/PlainTable'
import { useScenarioTotals } from '../api'
import { SCENARIOS } from '../model'

/** Cold, normal and mild weather forecasts of one product side by side. */
export function ScenariosPage() {
  const { t } = useTranslation('forecast')
  const f = useFormat()
  const { districts } = useConfig()
  const products = useCatalogue().data ?? []
  const [chosen, setProduct] = useState<number>()
  const [district, setDistrict] = useState<string>()
  const product = chosen ?? products[0]?.skuNo ?? 1
  const results = useScenarioTotals(product, district)
  const ready = results.every((r) => r.data)
  const months = results[1]?.data?.map((m) => m.month) ?? []
  const value = (i: number, month: string) => results[i]?.data?.find((m) => m.month === month)?.p50
  const label = (iso: string) => f.period(monthPeriod(iso.slice(0, 7)))
  return (
    <div className="space-y-4">
      <PageHeader title={t('scenariosTitle')} description={t('scenariosDescription')} />
      <FilterBar active={district !== undefined} onClear={() => setDistrict(undefined)}>
        <SelectFilter
          label={t('product')}
          value={String(product)}
          onChange={(p) => setProduct(p ? Number(p) : undefined)}
          options={products.map((p) => ({ value: String(p.skuNo), label: p.name }))}
        />
        <SelectFilter
          label={t('district')}
          value={district}
          onChange={setDistrict}
          options={districts.map((d) => ({ value: d, label: f.district(d) }))}
        />
      </FilterBar>
      <Panel title={t('scenariosChart')} description={t('scenariosNote')}>
        {!ready ? (
          <SkeletonRows />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <SimpleChart
              label={t('scenariosChart')}
              categories={months.map(label)}
              series={SCENARIOS.map((s, i) => ({
                name: t(`scenarios.${s}`),
                data: months.map((m) => value(i, m) ?? null),
              }))}
              format={(v) => f.number(v, { notation: 'compact', maximumFractionDigits: 1 })}
            />
            <PlainTable
              label={t('scenariosChart')}
              rows={months}
              getRowId={(m) => m}
              columns={[
                { id: 'month', header: t('month'), cell: label },
                ...SCENARIOS.map((s, i) => ({
                  id: s,
                  header: t(`scenarios.${s}`),
                  align: 'end' as const,
                  cell: (m: string) => f.number(value(i, m) ?? 0, { maximumFractionDigits: 0 }),
                })),
              ]}
            />
          </div>
        )}
      </Panel>
    </div>
  )
}
