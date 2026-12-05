import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlanMonths, useSelection } from '@/entities/plan/selection'
import { useProducts } from '@/entities/product/product'
import { ScenarioKind } from '@/shared/api/generated/model'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { TypeBadge } from '@/shared/components/TypeBadge'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { Label } from '@/shared/ui/label'
import { Switch } from '@/shared/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { useProductionPlan } from '../api'
import { shortfall } from '../lib/net-requirement'
import type { ProductionItem, ProductionSearch } from '../model'
import { NetRequirementTable } from './NetRequirementTable'
import { ProductionDrawer } from './ProductionDrawer'

interface ProductionPageProps {
  search: ProductionSearch
  onSearch: (search: ProductionSearch) => void
}

const isShort = ({ row }: ProductionItem) => (shortfall(row) ?? 0) > 0

export function ProductionPage({ search, onSearch }: ProductionPageProps) {
  const { t } = useTranslation(['production', 'common'])
  const f = useFormat()
  const { planVersionId, month } = useSelection()
  const [, second] = usePlanMonths()
  const horizon = month === second ? 'M2' : 'M1'
  const scenario = search.scenario ?? 'base'
  const { products, categories } = useProducts()
  const query = useProductionPlan(planVersionId, scenario)
  const [openId, setOpenId] = useState<string>()

  const rows = query.data?.rows
  const items = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]))
    return (rows ?? []).flatMap((row): ProductionItem[] => {
      const product = byId.get(row.productId)
      return product && row.month === horizon ? [{ row, product }] : []
    })
  }, [products, rows, horizon])
  const text = search.q?.trim().toLowerCase()
  const visible = items.filter(
    (item) =>
      (!search.category || item.product.category === search.category) &&
      (!search.short || isShort(item)) &&
      (!text ||
        [item.product.name, item.product.nameBn, item.product.sku].some((s) =>
          s?.toLowerCase().includes(text),
        )),
  )
  const open = items.find((i) => i.product.id === openId)
  const sum = (of: (i: ProductionItem) => number) => f.number(items.reduce((n, i) => n + of(i), 0))
  const set = (patch: Partial<ProductionSearch>) => onSearch({ ...search, ...patch })

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('title')}
        description={t('description', { month: f.period(monthPeriod(month)) })}
      />
      <QueryView query={query}>
        {(plan) => (
          <>
            <div className="mb-2 grid gap-3 md:grid-cols-3">
              <Total
                title={t('summaryNet')}
                value={sum((i) => i.row.netRequirement)}
                unit={t('common:unit.cartons')}
              >
                {t('netLong')}
              </Total>
              <Total
                title={t('summaryFeasible')}
                value={sum((i) => i.row.feasibleProduction?.value ?? 0)}
                unit={t('common:unit.cartons')}
              >
                <TypeBadge type="feasible_production" />
              </Total>
              <Total title={t('summaryShort')} value={f.number(items.filter(isShort).length)}>
                {t('ofProducts', { n: f.number(items.length) })}
              </Total>
            </div>
            <p className="mb-4 text-xs text-muted-foreground">{t('summaryHelp')}</p>
            <FilterBar
              active={Boolean(search.q ?? search.category ?? search.short)}
              onClear={() => onSearch({ scenario: search.scenario })}
            >
              <span id="scenario" className="text-xs">
                {t('scenario.label')}
              </span>
              <ToggleGroup
                aria-labelledby="scenario"
                variant="outline"
                value={[scenario]}
                onValueChange={([v]) =>
                  v && set({ scenario: v === 'base' ? undefined : (v as ScenarioKind) })
                }
              >
                {Object.values(ScenarioKind).map((k) => (
                  <ToggleGroupItem key={k} value={k} className="bg-card">
                    {t(`scenario.${k}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <SearchFilter label={t('search')} value={search.q} onChange={(q) => set({ q })} />
              <SelectFilter
                label={t('category')}
                value={search.category}
                onChange={(category) => set({ category })}
                options={categories.map((c) => ({ value: c, label: c }))}
              />
              <span className="flex items-center gap-2">
                <Switch
                  id="only-short"
                  checked={search.short ?? false}
                  onCheckedChange={(on) => set({ short: on || undefined })}
                />
                <Label htmlFor="only-short">{t('onlyShort')}</Label>
              </span>
            </FilterBar>
            <NetRequirementTable
              items={visible}
              openId={openId}
              onOpen={({ product }) => setOpenId(product.id)}
            />
            {open && (
              <ProductionDrawer
                item={open}
                planId={plan.id}
                scenario={scenario}
                onClose={() => setOpenId(undefined)}
              />
            )}
          </>
        )}
      </QueryView>
    </div>
  )
}

function Total(props: { title: string; value: string; unit?: string; children: ReactNode }) {
  return (
    <KpiCard title={props.title}>
      <p className="text-2xl font-semibold">
        {props.value}{' '}
        <span className="text-sm font-normal text-muted-foreground">{props.unit}</span>
      </p>
      <p className="text-xs text-muted-foreground">{props.children}</p>
    </KpiCard>
  )
}
