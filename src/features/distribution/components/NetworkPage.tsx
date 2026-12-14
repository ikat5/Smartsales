import { PlayIcon } from 'lucide-react'
import { cn } from 'cn'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCan } from '@/entities/session/session'
import type { ScenarioOut, TopsisResult, ZoneRow } from '@/shared/api/generated/backend/model'
import { SimpleChart } from '@/shared/charts/SimpleChart'
import { Figure } from '@/shared/components/Figure'
import { Details } from '@/shared/components/Details'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { StatusPill } from '@/shared/components/StatusPill'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { PlainTable } from '@/shared/table/PlainTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Skeleton } from '@/shared/ui/skeleton'
import { nearest, useDistrictCentres } from '@/shared/geo/districtCentres'
import { ModelDiagram } from './ModelDiagram'
import {
  useFrontier,
  useMonteCarlo,
  useRunScenarios,
  useFlows,
  useScenarios,
  useTopsis,
  useTornado,
  useWaterfall,
  useZones,
  type Kind,
} from '../api'

const GeoMap = lazy(() => import('@/shared/map/GeoMap'))
const KINDS: readonly Kind[] = ['A', 'B', 'C']
const words = (key: string) => key.replaceAll('_', ' ')

/** F3: three ways to get goods from the factory to the shops, side by side. */
export function NetworkPage() {
  const { t } = useTranslation('distribution')
  const can = useCan()
  const run = useRunScenarios()
  const [kind, setKind] = useState<Kind>('B')
  const scenarios = useScenarios()
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('networkTitle')}
        description={t('networkDescription')}
        actions={
          can('production.edit') && (
            <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
              <PlayIcon />
              {t('runAgain')}
            </Button>
          )
        }
      />
      <QueryView query={scenarios}>
        {(rows) => (
          <>
            <ModelCards scenarios={rows} picked={kind} onPick={setKind} />
            <DepotMap scenario={rows.find((s) => s.kind === kind)} />
            <Details title={t('analyst')}>
              <Compare scenarios={rows} />
              <div className="grid gap-4 xl:grid-cols-2">
                <Waterfall kind={kind} />
                <Tornado kind={kind} />
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                <MonteCarlo />
                <Frontier />
              </div>
              <Topsis />
              <Zones />
            </Details>
          </>
        )}
      </QueryView>
    </div>
  )
}

const kpi = (s: ScenarioOut, key: string) => s.kpis.find((k) => k.key === key)?.value.value ?? 0

function ModelCards({
  scenarios,
  picked,
  onPick,
}: {
  scenarios: ScenarioOut[]
  picked: Kind
  onPick: (k: Kind) => void
}) {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const cheapest = Math.min(...scenarios.map((s) => kpi(s, 'cost_per_carton')))
  const money = (v: number) => f.number(v / 1_000_000, { maximumFractionDigits: 1 })
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {KINDS.map((k) => {
        const s = scenarios.find((x) => x.kind === k)
        if (!s) return null
        const best = Math.abs(kpi(s, 'cost_per_carton') - cheapest) < 0.5
        return (
          <button
            key={k}
            type="button"
            aria-pressed={picked === k}
            onClick={() => onPick(k)}
            className={cn(
              'flex flex-col gap-3 rounded-xl bg-card p-4 text-left shadow-card transition',
              picked === k ? 'ring-2 ring-primary' : 'hover:bg-muted/50',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{t(`kind.${k}`)}</h2>
                <p className="text-sm text-muted-foreground">{t(`how.${k}`)}</p>
              </div>
              {best && <StatusPill tone="success">{t('cheapest')}</StatusPill>}
            </div>
            <ModelDiagram kind={k} label={t(`how.${k}`)} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t('perCarton')}</dt>
              <dd className="text-right font-semibold tabular-nums">
                {f.number(kpi(s, 'cost_per_carton'), { maximumFractionDigits: 0 })} BDT
              </dd>
              <dt className="text-muted-foreground">{t('perMonth')}</dt>
              <dd className="text-right tabular-nums">
                {t('million', { n: money(kpi(s, 'total_cost')) })}
              </dd>
              <dt className="text-muted-foreground">{t('depots')}</dt>
              <dd className="text-right tabular-nums">{f.number(kpi(s, 'hubs'))}</dd>
              <dt className="text-muted-foreground">{t('trucksUsed')}</dt>
              <dd className="text-right tabular-nums">{f.number(kpi(s, 'trucks'))}</dd>
              <dt className="text-muted-foreground">{t('co2')}</dt>
              <dd className="text-right tabular-nums">
                {f.number(kpi(s, 'co2_tonnes'), { maximumFractionDigits: 0 })} t
              </dd>
            </dl>
          </button>
        )
      })}
      <p className="text-xs text-muted-foreground lg:col-span-3">{t('legendNote')}</p>
    </div>
  )
}

const FACTORY_COLOR = '#111827'
const DEPOT_COLOR = '#f59e0b'

function DepotMap({ scenario }: { scenario: ScenarioOut | undefined }) {
  const { t } = useTranslation('distribution')
  const flows = useFlows(scenario?.id)
  const centres = useDistrictCentres().data ?? []
  const features = flows.data?.features ?? []
  const lines = features.map((ft, i) => ({
    id: String(i),
    name: `${Math.round(ft.properties.volume)} ${ft.properties.unit}`,
    geometry: ft.geometry,
    color: ft.properties.tier === 'primary' ? '#2563eb' : '#16a34a',
    width: ft.properties.tier === 'primary' ? 3 : 1.5,
  }))
  const starts = (tier: string) => [
    ...new Map(
      features
        .filter((ft) => ft.properties.tier === tier)
        .flatMap((ft) => {
          const start = ft.geometry.coordinates[0]
          return start ? [[String(start), start] as const] : []
        }),
    ).values(),
  ]
  const depots = starts('secondary').map(([lng, lat]) => ({
    lng,
    lat,
    name: nearest(centres, lng, lat),
  }))
  const factory = starts('primary')[0]
  const points = [
    ...(factory
      ? [
          {
            id: 'factory',
            name: t('factory'),
            lng: factory[0],
            lat: factory[1],
            color: FACTORY_COLOR,
            label: 'F',
          },
        ]
      : []),
    ...depots.map((d, i) => ({
      id: `d${i}`,
      name: t('depotIn', { place: d.name }),
      lng: d.lng,
      lat: d.lat,
      color: DEPOT_COLOR,
      label: 'D',
    })),
  ]
  return (
    <Panel
      title={t('mapTitle', { model: scenario ? t(`kind.${scenario.kind as Kind}`) : '' })}
      description={t('mapNote')}
    >
      <div className="space-y-3">
        <p className="text-sm">
          {depots.length === 0
            ? scenario?.kind === 'C'
              ? t('hybridNoDepot')
              : t('noDepots')
            : t('depotsAt', { places: depots.map((d) => d.name).join(', ') })}
        </p>
        <Suspense fallback={<Skeleton className="h-[30rem]" />}>
          <GeoMap label={t('mapNote')} shapes={lines} points={points} className="h-[30rem]" />
        </Suspense>
        <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="h-1 w-5 rounded bg-blue-600" />
            {t('legendPrimary')}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-0.5 w-5 rounded bg-green-600" />
            {t('legendSecondary')}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-3 rounded-full bg-amber-500" />
            {t('legendDepot')}
          </li>
        </ul>
      </div>
    </Panel>
  )
}

function Compare({ scenarios }: { scenarios: ScenarioOut[] }) {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const keys = scenarios[0]?.kpis.map((k) => k.key) ?? []
  return (
    <Panel
      title={t('compare')}
      description={t('compareNote', { method: scenarios[0]?.distanceMethod ?? '–' })}
      flush
    >
      <PlainTable
        label={t('compare')}
        rows={[...keys, 'solver']}
        getRowId={(k) => k}
        columns={[
          { id: 'kpi', header: t('kpi'), cell: (k) => (k === 'solver' ? t('solver') : words(k)) },
          ...scenarios.map((s) => ({
            id: s.id,
            header: s.name,
            align: 'end' as const,
            cell: (k: string) => {
              if (k === 'solver') {
                return `${s.solverStatus}${s.gap === null ? '' : ` · ${t('gap')} ${f.percent(s.gap)}`}`
              }
              const kpi = s.kpis.find((x) => x.key === k)
              return kpi ? <Figure m={kpi.value} variant="cell" /> : '–'
            },
          })),
        ]}
      />
    </Panel>
  )
}

function Waterfall({ kind }: { kind: Kind }) {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const query = useWaterfall(kind)
  return (
    <Panel title={t('waterfall')} description={t('waterfallNote')}>
      <QueryView query={query}>
        {(rows) => (
          <SimpleChart
            label={t('waterfall')}
            horizontal
            categories={rows.map((r) => words(r.key))}
            series={[
              {
                name: rows[0]?.value.unit ?? '',
                type: 'bar',
                data: rows.map((r) => r.value.value),
              },
            ]}
            format={(v) => f.number(v, { notation: 'compact', maximumFractionDigits: 1 })}
            className="h-80"
          />
        )}
      </QueryView>
    </Panel>
  )
}

function Tornado({ kind }: { kind: Kind }) {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const query = useTornado(kind)
  return (
    <Panel title={t('tornado')} description={t('tornadoNote')} flush>
      <QueryView query={query}>
        {(rows) => (
          <PlainTable
            label={t('tornado')}
            rows={[...rows].sort((a, b) => b.swing - a.swing)}
            getRowId={(r) => r.input}
            columns={[
              { id: 'input', header: t('input'), cell: (r) => r.input },
              {
                id: 'low',
                header: t('low'),
                align: 'end',
                cell: (r) => f.number(r.low, { maximumFractionDigits: 0 }),
              },
              {
                id: 'base',
                header: t('base'),
                align: 'end',
                cell: (r) => f.number(r.base, { maximumFractionDigits: 0 }),
              },
              {
                id: 'high',
                header: t('high'),
                align: 'end',
                cell: (r) => f.number(r.high, { maximumFractionDigits: 0 }),
              },
              {
                id: 'swing',
                header: t('swing'),
                align: 'end',
                cell: (r) => `${f.number(r.swing, { maximumFractionDigits: 1 })} ${r.unit}`,
              },
            ]}
          />
        )}
      </QueryView>
    </Panel>
  )
}

function MonteCarlo() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const query = useMonteCarlo()
  const n = (v: number) => f.number(v, { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 3 })
  return (
    <Panel
      title={t('montecarlo')}
      description={t('montecarloNote', { runs: f.number(query.data?.[0]?.runs ?? 0) })}
      flush
    >
      <QueryView query={query}>
        {(rows) => (
          <PlainTable
            label={t('montecarlo')}
            rows={rows}
            getRowId={(r) => `${r.kind}-${r.metric}`}
            columns={[
              { id: 'kind', header: t('model'), cell: (r) => r.kind },
              { id: 'metric', header: t('kpi'), cell: (r) => `${words(r.metric)} (${r.unit})` },
              { id: 'p05', header: 'P5', align: 'end', cell: (r) => n(r.p05) },
              { id: 'p50', header: 'P50', align: 'end', cell: (r) => n(r.p50) },
              { id: 'p95', header: 'P95', align: 'end', cell: (r) => n(r.p95) },
            ]}
          />
        )}
      </QueryView>
    </Panel>
  )
}

function Frontier() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const query = useFrontier()
  return (
    <Panel title={t('frontier')} description={t('frontierNote')} flush>
      <QueryView query={query}>
        {(rows) => (
          <PlainTable
            label={t('frontier')}
            rows={rows}
            getRowId={(r) => `${r.variant}-${r.z}`}
            columns={[
              { id: 'variant', header: t('variant'), cell: (r) => r.variant },
              {
                id: 'cost',
                header: t('costPerCarton'),
                align: 'end',
                cell: (r) => f.number(r.costPerCarton, { maximumFractionDigits: 0 }),
              },
              {
                id: 'fill',
                header: t('fillRate'),
                align: 'end',
                cell: (r) => f.percent(r.fillRate),
              },
              {
                id: 'eff',
                header: '',
                cell: (r) =>
                  r.efficient && <StatusPill tone="success">{t('efficient')}</StatusPill>,
              },
            ]}
          />
        )}
      </QueryView>
    </Panel>
  )
}

const CRITERIA = ['cost', 'service', 'risk', 'working_capital', 'control', 'co2'] as const

function Topsis() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const topsis = useTopsis()
  const [weights, setWeights] = useState<Record<string, string>>({})
  const result: TopsisResult | undefined = topsis.data
  const send = () =>
    topsis.mutate({
      data: {
        weights: Object.fromEntries(
          Object.entries(weights).flatMap(([k, v]) => (v === '' ? [] : [[k, Number(v)]])),
        ),
      },
    })
  return (
    <Panel title={t('topsis')} description={t('topsisNote')}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {CRITERIA.map((c) => (
            <label key={c} className="grid gap-1 text-xs">
              {words(c)}
              <Input
                type="number"
                min={0}
                step={0.05}
                className="w-28"
                placeholder={result ? f.number(result.weights[c] ?? 0) : '–'}
                value={weights[c] ?? ''}
                onChange={(e) => setWeights({ ...weights, [c]: e.target.value })}
              />
            </label>
          ))}
          <Button onClick={send} disabled={topsis.isPending}>
            {t('rank')}
          </Button>
        </div>
        {topsis.error && <p className="text-sm text-destructive">{topsis.error.message}</p>}
        {result && (
          <>
            <PlainTable
              label={t('topsis')}
              rows={result.ranking}
              getRowId={(r) => String(r.kind)}
              columns={[
                { id: 'kind', header: t('model'), cell: (r) => t(`kind.${r.kind as Kind}`) },
                {
                  id: 'closeness',
                  header: t('closeness'),
                  align: 'end',
                  cell: (r) => f.number(Number(r.closeness), { maximumFractionDigits: 3 }),
                },
                ...CRITERIA.map((c) => ({
                  id: c,
                  header: `${words(c)} (${result.criteria[c] === 'higher is better' ? '↑' : '↓'})`,
                  align: 'end' as const,
                  cell: (r: Record<string, unknown>) =>
                    f.number(Number(r[c]), { maximumFractionDigits: 2 }),
                })),
              ]}
            />
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {result.winnerChanges.length === 0 ? (
                <li>{t('noFlip')}</li>
              ) : (
                result.winnerChanges.map((w) => (
                  <li key={`${String(w.criterion)}-${String(w.weight)}`}>
                    {t('flip', {
                      criterion: words(String(w.criterion)),
                      weight: f.percent(Number(w.weight)),
                      from: String(w.from),
                      to: String(w.to),
                    })}
                  </li>
                ))
              )}
            </ul>
          </>
        )}
      </div>
    </Panel>
  )
}

function Zones() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const query = useZones()
  const n = (v: number) => f.number(v, { maximumFractionDigits: 0 })
  const columns: Column<ZoneRow>[] = [
    { id: 'district', header: t('district'), width: 140, cell: (r) => f.district(r.district) },
    { id: 'a', header: 'A', width: 80, align: 'end', cell: (r) => n(r.costA) },
    { id: 'b', header: 'B', width: 80, align: 'end', cell: (r) => n(r.costB) },
    { id: 'c', header: 'C', width: 80, align: 'end', cell: (r) => n(r.costC) },
    {
      id: 'winner',
      header: t('winner'),
      width: 90,
      cell: (r) => <StatusPill tone="info">{r.winner}</StatusPill>,
    },
    { id: 'reason', header: t('why'), width: 520, cell: (r) => r.reason },
  ]
  return (
    <Panel title={t('zones')} description={t('zonesNote')} flush>
      <QueryView query={query}>
        {(rows) => (
          <DataTable
            label={t('zones')}
            columns={columns}
            source={localRows(rows)}
            getRowId={(r) => r.district}
            rowName={(r) => r.district}
            className="h-96 rounded-none border-x-0 border-b-0"
          />
        )}
      </QueryView>
    </Panel>
  )
}
