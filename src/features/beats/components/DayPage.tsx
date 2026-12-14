import { Link } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { useTerritory, useTerritoryShops } from '@/entities/territory/territory'
import type { BeatOut, TerritoryOut } from '@/shared/api/generated/backend/model'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { PlainTable } from '@/shared/table/PlainTable'
import { Skeleton } from '@/shared/ui/skeleton'
import { useBeatDay } from '../api'

const GeoMap = lazy(() => import('@/shared/map/GeoMap'))

export function DayPage({ territoryId, date }: { territoryId: string; date: string }) {
  const { t } = useTranslation('beats')
  const territory = useTerritory(territoryId)
  return (
    <QueryView query={useBeatDay(territoryId, date)}>
      {(beat) =>
        beat ? (
          <BeatView beat={beat} territory={territory.data} />
        ) : (
          <EmptyState title={t('noBeatTitle')}>{t('noBeat')}</EmptyState>
        )
      }
    </QueryView>
  )
}

/** One day's visits in order, with the route on the map. Also used by the salesman's Today page. */
export function BeatView({ beat, territory }: { beat: BeatOut; territory?: TerritoryOut }) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  return (
    <div className="space-y-4">
      <PageHeader
        title={f.date(beat.visitDate, { weekday: 'long', day: 'numeric', month: 'long' })}
        description={t('dayDescription', {
          territory: beat.territory,
          salesman: beat.salesman ?? '–',
        })}
        actions={
          territory && (
            <Link
              to="/beats/calendar"
              search={{ territory: territory.id }}
              className="text-sm text-primary hover:underline"
            >
              {t('backToWeek')}
            </Link>
          )
        }
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard title={t('visits')}>
          <p className="text-2xl font-semibold tabular-nums">{f.number(beat.visits.length)}</p>
        </KpiCard>
        <KpiCard title={t('distance')}>
          <p className="text-2xl font-semibold tabular-nums">
            {f.number(beat.distance.value, { maximumFractionDigits: 1 })} km
          </p>
        </KpiCard>
        <KpiCard title={t('duration')}>
          <p className="text-2xl font-semibold tabular-nums">{f.duration(beat.duration.value)}</p>
        </KpiCard>
      </div>
      <RouteAndStops beat={beat} territory={territory} />
    </div>
  )
}

/** The day's route on the map with numbered stops, and the same stops as a list. */
export function RouteAndStops({ beat, territory }: { beat: BeatOut; territory?: TerritoryOut }) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const all = useTerritoryShops(territory?.id, territory?.shops ?? 0)
  const byCode = new Map(all.shops.map((s) => [s.code, s]))
  const path = beat.visits.flatMap((v) => {
    const loc = byCode.get(v.shopCode)?.location
    return loc
      ? [{ id: v.shopCode, name: `${v.position}. ${v.shopCode}`, lng: loc.lng, lat: loc.lat }]
      : []
  })
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title={t('route')}>
        {territory && all.ready ? (
          <Suspense fallback={<Skeleton className="h-96" />}>
            <GeoMap
              label={t('route')}
              shapes={
                territory.area
                  ? [{ id: territory.id, name: territory.name, geometry: territory.area }]
                  : []
              }
              path={path}
            />
          </Suspense>
        ) : (
          <Skeleton className="h-96" />
        )}
      </Panel>
      <Panel title={t('stops')} flush>
        <PlainTable
          label={t('stops')}
          rows={beat.visits}
          getRowId={(v) => `${v.position}`}
          columns={[
            { id: 'n', header: '#', align: 'end', cell: (v) => f.number(v.position) },
            { id: 'shop', header: t('shop'), cell: (v) => v.shopCode },
            {
              id: 'arrive',
              header: t('arrive'),
              align: 'end',
              cell: (v) => f.duration(v.arrivalMin),
            },
            {
              id: 'service',
              header: t('service'),
              align: 'end',
              cell: (v) => f.duration(v.serviceMin),
            },
          ]}
        />
      </Panel>
    </div>
  )
}
