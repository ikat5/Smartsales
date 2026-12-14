import { TargetIcon } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useCatalogue } from '@/entities/product/product'
import { useSelection } from '@/entities/plan/selection'
import { useConfig } from '@/entities/session/session'
import type { ShopTarget } from '@/shared/api/generated/backend/model'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { Figure } from '@/shared/components/Figure'
import { PageHeader } from '@/shared/components/PageHeader'
import { StatusPill } from '@/shared/components/StatusPill'
import { EmptyState } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Switch } from '@/shared/ui/switch'
import { Label } from '@/shared/ui/label'
import { useTargets } from '../api'
import type { TargetsSearch } from '../model'

interface TargetsPageProps {
  search: TargetsSearch
  onSearch: (next: TargetsSearch) => void
  onOpen: (id: string) => void
  openId?: string
  children?: ReactNode
}

export function TargetsPage({ search, onSearch, onOpen, openId, children }: TargetsPageProps) {
  const { t } = useTranslation('targets')
  const { planVersionId } = useSelection()
  if (!planVersionId) {
    return (
      <EmptyState icon={TargetIcon} title={t('noPlanTitle')}>
        {t('noPlan')}
      </EmptyState>
    )
  }
  return (
    <TargetList
      planId={planVersionId}
      search={search}
      onSearch={onSearch}
      onOpen={onOpen}
      openId={openId}
    >
      {children}
    </TargetList>
  )
}

function TargetList({
  planId,
  search,
  onSearch,
  onOpen,
  openId,
  children,
}: TargetsPageProps & { planId: string }) {
  const { t } = useTranslation('targets')
  const f = useFormat()
  const { districts } = useConfig()
  const catalogue = useCatalogue().data
  const products = useMemo(() => catalogue ?? [], [catalogue])
  const productName = useMemo(() => new Map(products.map((p) => [p.skuNo, p.name])), [products])
  const { query, source } = useTargets(planId, search)
  const set = (change: Partial<TargetsSearch>) => onSearch({ ...search, ...change })
  const active = Object.values(search).some((v) => v !== undefined)

  const columns: Column<ShopTarget>[] = [
    {
      id: 'shop',
      header: t('shop'),
      width: 190,
      cell: (r) => (
        <>
          <span className="block truncate font-medium">{r.shopCode}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {f.district(r.district)} · {r.distributor}
          </span>
        </>
      ),
    },
    {
      id: 'product',
      header: t('product'),
      width: 200,
      cell: (r) => (
        <span className="block truncate" title={productName.get(r.product)}>
          {productName.get(r.product) ?? `SKU ${r.product}`}
        </span>
      ),
    },
    {
      id: 'salesman',
      header: t('territory'),
      width: 190,
      cell: (r) => <span className="block truncate">{r.salesman ?? '–'}</span>,
    },
    {
      id: 'target',
      header: t('target'),
      align: 'end',
      width: 140,
      cell: (r) => <Figure m={r.target} variant="cell" className="font-medium" />,
    },
    {
      id: 'last',
      header: t('lastSales'),
      align: 'end',
      width: 140,
      cell: (r) => <Figure m={r.lastSales} variant="cell" />,
    },
    {
      id: 'potential',
      header: <span title={t('potentialHelp')}>{t('potential')}</span>,
      align: 'end',
      width: 110,
      cell: (r) => f.number(r.potential, { maximumFractionDigits: 1 }),
    },
    {
      id: 'changed',
      header: t('changed'),
      width: 110,
      cell: (r) => (r.overridden ? <StatusPill tone="info">{t('overridden')}</StatusPill> : null),
    },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t('title')}
        description={t('description', { n: f.number(query.data?.total ?? 0) })}
      />
      <FilterBar
        active={active}
        onClear={() => onSearch({})}
        trailing={
          <div className="flex items-center gap-2">
            <Switch
              id="nonzero"
              checked={search.nonzero ?? false}
              onCheckedChange={(on) => set({ nonzero: on || undefined })}
            />
            <Label htmlFor="nonzero">{t('nonzero')}</Label>
          </div>
        }
      >
        <SearchFilter
          label={t('searchShop')}
          value={search.shop}
          onChange={(shop) => set({ shop })}
        />
        <SelectFilter
          label={t('district')}
          value={search.district}
          onChange={(district) => set({ district })}
          options={districts.map((d) => ({ value: d, label: f.district(d) }))}
        />
        <SelectFilter
          label={t('product')}
          value={search.product?.toString()}
          onChange={(p) => set({ product: p ? Number(p) : undefined })}
          options={products.map((p) => ({ value: String(p.skuNo), label: p.name }))}
        />
        <SearchFilter
          label={t('searchTerritory')}
          value={search.salesman}
          onChange={(salesman) => set({ salesman })}
        />
      </FilterBar>
      <DataTable
        label={t('title')}
        columns={columns}
        source={source}
        getRowId={(r) => r.id}
        rowName={(r) => `${r.shopCode} ${productName.get(r.product) ?? r.product}`}
        onOpenRow={(r) => onOpen(r.id)}
        activeRowId={openId}
        rowHeight={48}
        className="min-h-80 flex-1"
        empty={<EmptyState title={t('emptyTitle')}>{t('empty')}</EmptyState>}
      />
      {children}
    </div>
  )
}
