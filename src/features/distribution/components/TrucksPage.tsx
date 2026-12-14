import { PlayIcon, TruckIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCan } from '@/entities/session/session'
import type { CompareMetric, LoadPlanOut, TripOut } from '@/shared/api/generated/backend/model'
import { CompareCard } from '@/shared/components/CompareCard'
import { Details } from '@/shared/components/Details'
import { Figure } from '@/shared/components/Figure'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { StatusPill } from '@/shared/components/StatusPill'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { placeName } from '@/shared/lib/places'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Button } from '@/shared/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { useLanes, useLoadPlans, usePlanTrucks, useTruckKpis } from '../api'

type Scenario = 'baseline' | 'plan'

/** The measures a manager reads first, in this order. */
const MAIN = {
  cost_per_month_bdt: { better: 'lower', unit: 'BDT' },
  hired_trips_per_month: { better: 'lower', unit: 'tripsUnit' },
  trips_per_month: { better: 'lower', unit: 'tripsUnit' },
  empty_km_pct: { better: 'lower', unit: '%' },
  weight_fill_pct: { better: 'higher', unit: '%' },
  co2_tonnes_per_month: { better: 'lower', unit: 't' },
} as const
type MainKey = keyof typeof MAIN

/** F5: how trucks run today and with the plan that brings back returns and packaging. */
export function TrucksPage() {
  const { t } = useTranslation('distribution')
  const can = useCan()
  const run = usePlanTrucks()
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('trucksTitle')}
        description={t('trucksDescription')}
        actions={
          can('production.edit') && (
            <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
              <PlayIcon />
              {t('runAgain')}
            </Button>
          )
        }
      />
      <QueryView query={useTruckKpis()}>{(rows) => <Kpis rows={rows} />}</QueryView>
      <Trips />
      <Details title={t('analyst')}>
        <LoadPlans />
      </Details>
    </div>
  )
}

function Kpis({ rows }: { rows: CompareMetric[] }) {
  const { t } = useTranslation('distribution')
  const main = (Object.keys(MAIN) as MainKey[]).flatMap((k) => rows.filter((r) => r.metric === k))
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {main.map((r) => {
        const c = MAIN[r.metric as MainKey]
        return (
          <CompareCard
            key={r.metric}
            title={t(`truckMetrics.${r.metric as MainKey}`)}
            before={r.today.value}
            after={r.plan.value}
            unit={c.unit === 'tripsUnit' ? t('tripsUnit') : c.unit}
            better={c.better}
          />
        )
      })}
    </div>
  )
}

const MONDAY = Date.UTC(2024, 0, 1)

function Trips() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const [scenario, setScenario] = useState<Scenario>('plan')
  const query = useLanes(scenario)
  const words = { factory: t('factory'), distributor: t('distributor'), returns: t('returnsFrom') }
  const day = (n: number) =>
    f.date(new Date(MONDAY + n * 86_400_000).toISOString().slice(0, 10), { weekday: 'long' })
  return (
    <Panel
      title={t('trips')}
      description={t('tripsNote')}
      actions={
        <ToggleGroup
          variant="outline"
          value={[scenario]}
          onValueChange={([v]) => v && setScenario(v as Scenario)}
          aria-label={t('scenario')}
        >
          <ToggleGroupItem value="baseline">{t('today')}</ToggleGroupItem>
          <ToggleGroupItem value="plan">{t('plan')}</ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <QueryView query={query}>
        {(trips) => (
          <ul className="grid gap-3 lg:grid-cols-2">
            {[...trips]
              .sort((a, b) => a.weekday - b.weekday || a.trip - b.trip)
              .slice(0, 12)
              .map((trip) => (
                <TripCard
                  key={trip.trip}
                  trip={trip}
                  day={day(trip.weekday)}
                  name={(c) => placeName(c, words)}
                />
              ))}
          </ul>
        )}
      </QueryView>
      <p className="mt-3 text-xs text-muted-foreground">
        {t('firstTwelve', { n: f.number(query.data?.length ?? 0) })}
      </p>
    </Panel>
  )
}

function TripCard({
  trip,
  day,
  name,
}: {
  trip: TripOut
  day: string
  name: (code: string) => string
}) {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const km = trip.legs.reduce((n, l) => n + l.km, 0)
  return (
    <li className="rounded-lg border p-3">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <TruckIcon aria-hidden className="size-4 text-muted-foreground" />
        <span className="font-medium">{day}</span>
        <span className="text-muted-foreground">· {t('truckSize', { size: trip.truck })}</span>
        <span className="text-muted-foreground">
          · {f.number(km, { maximumFractionDigits: 0 })} km
        </span>
        {trip.hired && <StatusPill tone="warning">{t('hired')}</StatusPill>}
      </p>
      <ol className="flex flex-wrap items-center gap-1 text-sm">
        <li className="rounded bg-foreground px-2 py-0.5 text-background">
          {name(trip.legs[0]?.origin ?? 'factory')}
        </li>
        {trip.legs.map((l) => (
          <li key={l.position} className="flex items-center gap-1">
            <span
              aria-hidden
              className={l.kind === 'empty' ? 'text-amber-600' : 'text-muted-foreground'}
            >
              {l.kind === 'empty' ? '⇢' : '→'}
            </span>
            <span className="sr-only">{l.kind === 'empty' ? t('emptyLeg') : t('loadedLeg')}</span>
            <span
              className={
                l.destination === 'factory'
                  ? 'rounded bg-foreground px-2 py-0.5 text-background'
                  : 'rounded bg-muted px-2 py-0.5'
              }
            >
              {name(l.destination)}
            </span>
          </li>
        ))}
      </ol>
      {trip.legs.some((l) => l.kind === 'empty') && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{t('hasEmpty')}</p>
      )}
    </li>
  )
}

function LoadPlans() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const { source } = useLoadPlans()
  const words = { factory: t('factory'), distributor: t('distributor'), returns: t('returnsFrom') }
  const columns: Column<LoadPlanOut>[] = [
    { id: 'week', header: t('week'), width: 110, cell: (r) => f.date(r.week) },
    { id: 'truck', header: t('truck'), width: 80, cell: (r) => r.truckType },
    {
      id: 'stops',
      header: t('stops'),
      width: 220,
      cell: (r) => r.stops.map((c) => placeName(c, words)).join(', '),
    },
    {
      id: 'pickups',
      header: t('pickups'),
      width: 240,
      cell: (r) => r.pickups.map((c) => placeName(c, words)).join(', ') || '–',
    },
    {
      id: 'weight',
      header: t('weightFill'),
      width: 110,
      align: 'end',
      cell: (r) => f.percent(r.weightFillPct / 100),
    },
    {
      id: 'cost',
      header: t('cost'),
      width: 150,
      align: 'end',
      cell: (r) => <Figure m={r.cost} variant="cell" />,
    },
  ]
  return (
    <DataTable
      label={t('loadPlans')}
      columns={columns}
      source={source}
      getRowId={(r) => r.tripId}
      rowName={(r) => r.truckType}
      className="h-96"
    />
  )
}
