import { cn } from 'cn'
import { CalendarOffIcon, RouteIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCan } from '@/entities/session/session'
import { DAY_COLORS, useTerritoryList } from '@/entities/territory/territory'
import type { BeatOut, TerritoryOut } from '@/shared/api/generated/backend/model'
import { FilterBar, SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { useOptimize, useWeek } from '../api'
import type { CalendarSearch } from '../model'
import { RouteAndStops } from './DayPage'

interface CalendarPageProps {
  search: CalendarSearch
  onSearch: (next: CalendarSearch) => void
}

/** One salesman's week: a card per working day, and the route of the day you pick. */
export function CalendarPage({ search, onSearch }: CalendarPageProps) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const can = useCan()
  const optimize = useOptimize()
  const territories = [...(useTerritoryList().data ?? [])].sort((a, b) =>
    (a.salesman ?? a.name).localeCompare(b.salesman ?? b.name),
  )
  // Open on the salesman with the most shops, so the first view shows a full week.
  const busiest = territories.reduce<TerritoryOut | undefined>(
    (m, x) => (!m || x.shops > m.shops ? x : m),
    undefined,
  )
  const territory = territories.find((x) => x.id === search.territory) ?? busiest
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('calendarTitle')}
        description={t('calendarDescription')}
        actions={
          can('beat.optimize') && (
            <Button
              variant="outline"
              disabled={optimize.isPending}
              onClick={() => optimize.mutate()}
            >
              <RouteIcon />
              {t('optimize')}
            </Button>
          )
        }
      />
      <FilterBar active={false} onClear={() => onSearch({})}>
        <SelectFilter
          label={t('salesman')}
          value={territory?.id}
          onChange={(next) => onSearch({ territory: next })}
          options={territories.map((x) => ({
            value: x.id,
            label: `${x.salesman ?? x.name} · ${f.district(x.district)}`,
          }))}
        />
      </FilterBar>
      {territory && <Week key={territory.id} territory={territory} />}
    </div>
  )
}

function Week({ territory }: { territory: TerritoryOut }) {
  return (
    <QueryView query={useWeek(territory.id)}>
      {(beats) => <Days beats={beats} territory={territory} />}
    </QueryView>
  )
}

function Days({ beats, territory }: { beats: BeatOut[]; territory: TerritoryOut }) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const firstBusy = Math.max(
    0,
    beats.findIndex((b) => b.visits.length > 0),
  )
  const [picked, setPicked] = useState(firstBusy)
  const beat = beats[picked]
  if (beats.length === 0) return <EmptyState title={t('noBeats')} />
  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {beats.map((b, i) => {
          const empty = b.visits.length === 0
          return (
            <li key={b.id}>
              <button
                type="button"
                disabled={empty}
                aria-pressed={i === picked}
                onClick={() => setPicked(i)}
                className={cn(
                  'flex h-full w-full flex-col gap-1 rounded-xl border-t-4 bg-card p-3 text-left shadow-card transition',
                  i === picked ? 'ring-2 ring-primary' : 'hover:bg-muted/60',
                  empty && 'opacity-60',
                )}
                style={{ borderTopColor: DAY_COLORS[i % DAY_COLORS.length] }}
              >
                <span className="font-semibold">{f.date(b.visitDate, { weekday: 'long' })}</span>
                <span className="text-xs text-muted-foreground">
                  {f.date(b.visitDate, { day: 'numeric', month: 'short' })}
                </span>
                {empty ? (
                  <span className="mt-2 flex items-center gap-1 text-sm text-muted-foreground">
                    <CalendarOffIcon aria-hidden className="size-4" />
                    {t('noVisits')}
                  </span>
                ) : (
                  <>
                    <span className="mt-2 text-2xl font-semibold tabular-nums">
                      {f.number(b.visits.length)}
                    </span>
                    <span className="text-xs text-muted-foreground">{t('shopsToVisit')}</span>
                    <span className="mt-1 text-sm tabular-nums">
                      {f.number(b.distance.value, { maximumFractionDigits: 1 })} km ·{' '}
                      {f.duration(b.duration.value)}
                    </span>
                  </>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {beat && beat.visits.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">
            {t('routeOf', {
              day: f.date(beat.visitDate, { weekday: 'long' }),
              name: territory.salesman ?? territory.name,
            })}
          </h2>
          <RouteAndStops beat={beat} territory={territory} />
        </section>
      )}
    </div>
  )
}
