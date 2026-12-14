import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { UserRoundIcon } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfig } from '@/entities/session/session'
import {
  DAY_COLORS,
  useTerritoryList,
  useTerritoryShops,
  useTerritoryWeek,
} from '@/entities/territory/territory'
import type { TerritoryOut } from '@/shared/api/generated/backend/model'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { Skeleton } from '@/shared/ui/skeleton'

const GeoMap = lazy(() => import('@/shared/map/GeoMap'))
const NOT_THIS_WEEK = '#9ca3af'

interface TerritoriesPageProps {
  district: string | undefined
  selected: string | undefined
  onDistrict: (district: string | undefined) => void
  onSelect: (id: string) => void
}

/** Who visits which shop: pick a salesman, see their shops on the map coloured by visit day. */
export function TerritoriesPage({
  district,
  selected,
  onDistrict,
  onSelect,
}: TerritoriesPageProps) {
  const { t } = useTranslation('territories')
  const f = useFormat()
  const { districts } = useConfig()
  const [q, setQ] = useState<string>()
  const list = useTerritoryList(district)
  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <FilterBar
        active={district !== undefined || q !== undefined}
        onClear={() => (onDistrict(undefined), setQ(undefined))}
      >
        <SearchFilter label={t('searchSalesman')} value={q} onChange={setQ} />
        <SelectFilter
          label={t('district')}
          value={district}
          onChange={onDistrict}
          options={districts.map((d) => ({ value: d, label: f.district(d) }))}
        />
      </FilterBar>
      <QueryView query={list}>
        {(all) => {
          const shown = all
            .filter((x) => !q || (x.salesman ?? '').toLowerCase().includes(q.toLowerCase()))
            .sort((a, b) => (a.salesman ?? '').localeCompare(b.salesman ?? ''))
          const current = all.find((x) => x.id === selected) ?? shown[0]
          return (
            <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
              <nav
                aria-label={t('salesmen')}
                className="max-h-[42rem] space-y-1 overflow-y-auto pr-1"
              >
                {shown.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => onSelect(x.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-muted',
                      x.id === current?.id && 'bg-primary/10 ring-1 ring-primary/30',
                    )}
                  >
                    <UserRoundIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {x.salesman ?? t('noSalesman')}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {t('shopsIn', { n: f.number(x.shops), district: f.district(x.district) })}
                      </span>
                    </span>
                  </button>
                ))}
              </nav>
              {current && <Salesman territory={current} />}
            </div>
          )
        }}
      </QueryView>
    </div>
  )
}

function Salesman({ territory }: { territory: TerritoryOut }) {
  const { t } = useTranslation('territories')
  const f = useFormat()
  const shops = useTerritoryShops(territory.id, territory.shops)
  const week = useTerritoryWeek(territory.id).data ?? []
  // Shop code -> index of the working day it is visited on.
  const dayOf = new Map<string, number>()
  week.forEach((beat, i) => beat.visits.forEach((v) => dayOf.set(v.shopCode, i)))
  const dayName = (iso: string) => f.date(iso, { weekday: 'long' })
  const points = shops.shops.flatMap((s) => {
    if (!s.location) return []
    const day = dayOf.get(s.code)
    return [
      {
        id: s.id,
        name:
          day === undefined
            ? `${s.code} · ${t('notThisWeek')}`
            : `${s.code} · ${dayName(week[day]?.visitDate ?? '')}`,
        lng: s.location.lng,
        lat: s.location.lat,
        color: day === undefined ? NOT_THIS_WEEK : DAY_COLORS[day % DAY_COLORS.length],
      },
    ]
  })
  return (
    <Panel
      title={territory.salesman ?? t('noSalesman')}
      description={t('covers', {
        n: f.number(territory.shops),
        district: f.district(territory.district),
        distributor: territory.distributor?.replace('org_', '') ?? '–',
      })}
      actions={
        <Link
          to="/beats/calendar"
          search={{ territory: territory.id }}
          className="text-sm font-medium text-primary hover:underline"
        >
          {t('week')}
        </Link>
      }
    >
      <div className="space-y-3">
        <ul className="flex flex-wrap gap-2 text-sm" aria-label={t('legend')}>
          {week.map((beat, i) => (
            <li
              key={beat.id}
              className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1"
            >
              <span
                aria-hidden
                className="size-2.5 rounded-full"
                style={{ background: DAY_COLORS[i % DAY_COLORS.length] }}
              />
              {dayName(beat.visitDate)} · {t('nShops', { n: f.number(beat.visits.length) })}
            </li>
          ))}
          <li className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ background: NOT_THIS_WEEK }}
            />
            {t('notThisWeek')}
          </li>
        </ul>
        {shops.ready ? (
          <Suspense fallback={<Skeleton className="h-[30rem]" />}>
            <GeoMap
              label={t('mapLabel', { name: territory.salesman ?? '' })}
              shapes={
                territory.area
                  ? [{ id: territory.id, name: territory.name, geometry: territory.area }]
                  : []
              }
              points={points}
              className="h-[30rem]"
            />
          </Suspense>
        ) : (
          <Skeleton className="h-[30rem]" />
        )}
        <Link
          to="/territories/$territoryId"
          params={{ territoryId: territory.id }}
          className="inline-block text-sm text-primary hover:underline"
        >
          {t('allShops')}
        </Link>
      </div>
    </Panel>
  )
}
