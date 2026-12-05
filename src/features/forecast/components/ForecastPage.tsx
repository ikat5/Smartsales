import { TrendingUpIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import { useProducts } from '@/entities/product/product'
import { Can } from '@/entities/session/PermissionGate'
import { Confidence, type ForecastRow } from '@/shared/api/generated/model'
import { ConfidenceChip } from '@/shared/components/ConfidenceChip'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { PageHeader } from '@/shared/components/PageHeader'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { QueryView } from '@/shared/components/states'
import { TypeBadge } from '@/shared/components/TypeBadge'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Button } from '@/shared/ui/button'
import { useForecasts, useRunForecast } from '../api'
import type { ForecastSearch } from '../model'
import { ForecastDetail } from './ForecastDetail'

interface ForecastPageProps {
  search: ForecastSearch
  onSearch: (search: ForecastSearch) => void
}

export function ForecastPage({ search, onSearch }: ForecastPageProps) {
  const { t } = useTranslation(['forecast', 'common'])
  const f = useFormat()
  const { categories } = useProducts()
  const { query, source } = useForecasts(search)
  const [running, setRunning] = useState(false)
  const run = useRunForecast()
  const track = useJobTray((s) => s.track)
  const first = query.data?.items[0]
  const productId = search.product ?? first?.product.id
  const m1 = first && f.period(first.m1.period)
  const m2 = first && f.period(first.m2.period)

  const columns = useMemo((): Column<ForecastRow>[] => {
    const header = (month: string | undefined) => (
      <span className="inline-flex flex-col items-end">
        <TypeBadge type="forecast" />
        <span className="font-normal text-muted-foreground">{month}</span>
      </span>
    )
    return [
      {
        id: 'product',
        header: t('product'),
        width: 150,
        cell: ({ product: p }) => (
          <>
            <span className="block truncate font-medium">{f.pick(p.name, p.nameBn)}</span>
            <span className="text-xs text-muted-foreground">{p.sku}</span>
          </>
        ),
      },
      {
        id: 'm1',
        header: header(m1),
        width: 100,
        align: 'end',
        cell: (r) => <NumberWithMeta {...r.m1} variant="cell" />,
      },
      {
        id: 'm2',
        header: header(m2),
        width: 100,
        align: 'end',
        cell: (r) => <NumberWithMeta {...r.m2} variant="cell" />,
      },
      {
        id: 'error',
        headerText: t('confidence'),
        header: (
          <span title={t('errorHelp')}>
            {t('confidence')}
            <span className="block font-normal text-muted-foreground">{t('error')}</span>
          </span>
        ),
        width: 90,
        cell: (r) => (
          <>
            {r.m1.confidence && <ConfidenceChip level={r.m1.confidence} short />}
            <span className="block text-xs text-muted-foreground">
              {f.percent(r.wapeM1)} / {f.percent(r.wapeM2)}
            </span>
          </>
        ),
      },
    ]
  }, [t, f, m1, m2])

  const set = (patch: Partial<ForecastSearch>) =>
    onSearch({ ...search, product: undefined, ...patch })
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Can permission="production.edit">
            <Button variant="outline" onClick={() => setRunning(true)}>
              <TrendingUpIcon />
              {t('run')}
            </Button>
          </Can>
        }
      />
      <FilterBar
        active={Boolean(search.q ?? search.category ?? search.confidence)}
        onClear={() => onSearch({})}
      >
        <SearchFilter label={t('search')} value={search.q} onChange={(q) => set({ q })} />
        <SelectFilter
          label={t('category')}
          value={search.category}
          onChange={(category) => set({ category })}
          options={categories.map((c) => ({ value: c, label: c }))}
        />
        <SelectFilter
          label={t('confidence')}
          value={search.confidence}
          onChange={(confidence) => set({ confidence })}
          options={Object.values(Confidence).map((c) => ({
            value: c,
            label: t(`common:confidenceShort.${c}`),
          }))}
        />
      </FilterBar>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <QueryView query={query}>
          {() => (
            <DataTable
              label={t('listTitle')}
              columns={columns}
              source={source}
              getRowId={(r) => r.product.id}
              rowName={(r) => f.pick(r.product.name, r.product.nameBn)}
              onOpenRow={(r) => onSearch({ ...search, product: r.product.id })}
              activeRowId={productId}
              rowHeight={50}
              className="h-80 xl:sticky xl:top-0 xl:h-[calc(100dvh-13rem)]"
              empty={<p className="p-8 text-center text-muted-foreground">{t('empty')}</p>}
            />
          )}
        </QueryView>
        {productId && <ForecastDetail key={productId} productId={productId} />}
      </div>
      <ReasonDialog
        open={running}
        onClose={() => setRunning(false)}
        title={t('runTitle')}
        description={t('runHelp')}
        confirmLabel={t('run')}
        pending={run.isPending}
        onConfirm={(reason) =>
          run.mutate(
            { data: { reason } },
            {
              onSuccess: ({ jobId }) => {
                track(jobId)
                setRunning(false)
              },
            },
          )
        }
      />
    </>
  )
}
