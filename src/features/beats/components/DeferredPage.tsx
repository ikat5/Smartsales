import { Link } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSalesmen } from '@/entities/territory/territory'
import { DeferredReason, type DeferredVisitRow } from '@/shared/api/generated/model'
import { FilterBar, SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { useDeferredVisits } from '../api'
import type { DeferredSearch } from '../model'

interface DeferredPageProps {
  search: DeferredSearch
  onSearch: (search: DeferredSearch) => void
}

const LINK =
  'text-primary underline underline-offset-4 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function DeferredPage({ search, onSearch }: DeferredPageProps) {
  const { t } = useTranslation(['beats', 'common'])
  const f = useFormat()
  const salesmen = useSalesmen().data ?? []
  const { query, source } = useDeferredVisits(search)
  const columns = useMemo(
    (): Column<DeferredVisitRow>[] => [
      {
        id: 'shop',
        header: t('shop'),
        width: 230,
        cell: ({ shop }) => (
          <>
            <span className="block truncate font-medium">{f.pick(shop.name, shop.nameBn)}</span>
            <span className="text-xs text-muted-foreground">
              {shop.code} · {t(`common:importance.${shop.importance}`)}
            </span>
          </>
        ),
      },
      { id: 'salesman', header: t('salesman'), cell: (r) => r.salesman?.name, width: 170 },
      {
        id: 'reason',
        header: t('reason'),
        cell: (r) => t(`reasons.${r.visit.reason}`),
        width: 160,
      },
      {
        id: 'suggestion',
        header: t('suggestion'),
        width: 300,
        cell: ({ visit, shop }) => (
          <>
            {/* Advice from the API is English only, so Bangla readers get the standard advice for the reason. */}
            <span className="block truncate">
              {f.language === 'en'
                ? (visit.suggestion ?? t(`advice.${visit.reason}`))
                : t(`advice.${visit.reason}`)}
            </span>
            {visit.reason === 'missing_location' ? (
              <Link to="/data/manual-queue" search={{ q: shop.code }} className={LINK}>
                {t('fixLocation')}
              </Link>
            ) : (
              shop.territoryId && (
                <Link
                  to="/territories/$territoryId"
                  params={{ territoryId: shop.territoryId }}
                  search={{ q: shop.code }}
                  className={LINK}
                >
                  {t('openTerritory')}
                </Link>
              )
            )}
          </>
        ),
      },
    ],
    [t, f],
  )
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={t('deferredTitle')} description={t('deferredDescription')} />
      <FilterBar active={Object.values(search).some(Boolean)} onClear={() => onSearch({})}>
        <SelectFilter
          label={t('reason')}
          value={search.reason}
          onChange={(reason) => onSearch({ ...search, reason })}
          options={Object.values(DeferredReason).map((r) => ({
            value: r,
            label: t(`reasons.${r}`),
          }))}
        />
        {salesmen.length > 1 && (
          <SelectFilter
            label={t('salesman')}
            value={search.salesman}
            onChange={(salesman) => onSearch({ ...search, salesman })}
            options={salesmen.map((s) => ({ value: s.id, label: s.name }))}
          />
        )}
      </FilterBar>
      <QueryView query={query}>
        {() => (
          <DataTable
            label={t('deferredTitle')}
            columns={columns}
            source={source}
            getRowId={(r) => r.visit.shopId}
            rowName={(r) => f.pick(r.shop.name, r.shop.nameBn)}
            rowHeight={54}
            className="min-h-80 flex-1"
            empty={<EmptyState title={t('deferredEmptyTitle')}>{t('deferredEmpty')}</EmptyState>}
          />
        )}
      </QueryView>
    </div>
  )
}
