import { Link } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { useTerritory, useTerritoryShops } from '@/entities/territory/territory'
import type { ShopOut, TerritoryOut } from '@/shared/api/generated/backend/model'
import { FilterBar, SearchFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { StatusPill } from '@/shared/components/StatusPill'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Skeleton } from '@/shared/ui/skeleton'
import { useShopRows } from '../api'

const GeoMap = lazy(() => import('@/shared/map/GeoMap'))

interface TerritoryPageProps {
  territoryId: string
  q: string | undefined
  onQ: (q: string | undefined) => void
}

export function TerritoryPage({ territoryId, q, onQ }: TerritoryPageProps) {
  return (
    <QueryView query={useTerritory(territoryId)}>
      {(territory) => <Content territory={territory} q={q} onQ={onQ} />}
    </QueryView>
  )
}

function Content({
  territory,
  q,
  onQ,
}: {
  territory: TerritoryOut
  q: string | undefined
  onQ: (q: string | undefined) => void
}) {
  const { t } = useTranslation('territories')
  const f = useFormat()
  const all = useTerritoryShops(territory.id, territory.shops)
  const { source } = useShopRows(territory.id, q)
  const columns: Column<ShopOut>[] = [
    {
      id: 'code',
      header: t('shopCode'),
      width: 120,
      cell: (s) => <span className="font-medium">{s.code}</span>,
    },
    { id: 'type', header: t('type'), width: 100, cell: (s) => s.shopType ?? '–' },
    { id: 'importance', header: t('importance'), width: 110, cell: (s) => s.importance ?? '–' },
    {
      id: 'visits',
      header: t('visitsPerMonth'),
      width: 120,
      align: 'end',
      cell: (s) => f.number(s.visitsPerMonth),
    },
    {
      id: 'gps',
      header: t('gps'),
      width: 110,
      cell: (s) => (
        <StatusPill tone={s.gpsQuality === 'exact' ? 'success' : 'warning'}>
          {s.gpsQuality}
        </StatusPill>
      ),
    },
  ]
  return (
    <div className="space-y-4">
      <PageHeader
        title={territory.salesman ?? territory.name}
        description={t('detailDescription', {
          district: f.district(territory.district),
          distributor: territory.distributor ?? '–',
          salesman: territory.salesman ?? t('noSalesman'),
          n: f.number(territory.shops),
        })}
        actions={
          <Link to="/territories" className="text-sm text-primary hover:underline">
            {t('back')}
          </Link>
        }
      />
      <Panel
        title={t('map')}
        actions={
          <>
            <Link
              to="/beats/calendar"
              search={{ territory: territory.id }}
              className="text-sm text-primary hover:underline"
            >
              {t('week')}
            </Link>
          </>
        }
      >
        {all.ready ? (
          <Suspense fallback={<Skeleton className="h-96" />}>
            <GeoMap
              label={t('map')}
              shapes={
                territory.area
                  ? [{ id: territory.id, name: territory.name, geometry: territory.area }]
                  : []
              }
              points={all.shops.flatMap((s) =>
                s.location
                  ? [{ id: s.id, name: s.code, lng: s.location.lng, lat: s.location.lat }]
                  : [],
              )}
            />
          </Suspense>
        ) : (
          <Skeleton className="h-96" />
        )}
      </Panel>
      <Panel title={t('shopsTitle')} flush>
        <div className="px-4">
          <FilterBar active={q !== undefined} onClear={() => onQ(undefined)}>
            <SearchFilter label={t('shopCode')} value={q} onChange={onQ} />
          </FilterBar>
        </div>
        <DataTable
          label={t('shopsTitle')}
          columns={columns}
          source={source}
          getRowId={(s) => s.id}
          rowName={(s) => s.code}
          className="h-96 rounded-none border-x-0 border-b-0"
        />
      </Panel>
    </div>
  )
}
