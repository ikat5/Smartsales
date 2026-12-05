import { Link } from '@tanstack/react-router'
import { ChevronLeftIcon, ChevronRightIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react'
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelection } from '@/entities/plan/selection'
import { useById, useTerritories } from '@/entities/territory/territory'
import type { BeatDetail } from '@/shared/api/generated/model'
import { ApiError } from '@/shared/api/http'
import { PageHeader } from '@/shared/components/PageHeader'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { addDays } from '@/shared/lib/dates'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { buttonVariants } from '@/shared/ui/button'
import { Skeleton } from '@/shared/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import { useBeat } from '../api'
import { dayMinutes, stopsOf, type Stop } from '../model'
import { RouteTimeline } from './RouteTimeline'

const RouteMap = lazy(() => import('./RouteMap'))

export function RoutePage({ salesmanId, date }: { salesmanId: string; date: string }) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const query = useBeat(salesmanId, date)
  const noRoute = query.error instanceof ApiError && query.error.status === 404
  const step = (days: number) => ({ salesmanId, date: addDays(date, days) })
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('routeTitle', {
          date: f.date(date, { weekday: 'long', day: 'numeric', month: 'long' }),
        })}
        description={query.data?.salesman.name}
        actions={
          <>
            <Link
              to="/beats/calendar"
              search={{ salesman: query.data?.salesman.id, start: date }}
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('backToCalendar')}
            </Link>
            <Link
              to="/beats/$salesmanId/$date"
              params={step(-1)}
              aria-label={t('previousDay')}
              className={buttonVariants({ variant: 'outline', size: 'icon' })}
            >
              <ChevronLeftIcon />
            </Link>
            <Link
              to="/beats/$salesmanId/$date"
              params={step(1)}
              aria-label={t('nextDay')}
              className={buttonVariants({ variant: 'outline', size: 'icon' })}
            >
              <ChevronRightIcon />
            </Link>
          </>
        }
      />
      {noRoute ? (
        <EmptyState title={t('noRoute')}>{t('noRouteHelp')}</EmptyState>
      ) : (
        <QueryView query={query}>
          {(detail) => <RouteView key={detail.beat.id} detail={detail} />}
        </QueryView>
      )}
    </div>
  )
}

function RouteView({ detail }: { detail: BeatDetail }) {
  const { t } = useTranslation(['beats', 'common'])
  const f = useFormat()
  const { planVersionId } = useSelection()
  const territory = useById(useTerritories(planVersionId).data)(detail.salesman.territoryIds[0])
  const [activeSeq, setActiveSeq] = useState<number>()
  const selectStop = useCallback(
    (seq: number) => setActiveSeq((prev) => (prev === seq ? undefined : seq)),
    [],
  )
  const { beat, salesman, depot } = detail
  const stops = useMemo(() => stopsOf(detail), [detail])
  const total = dayMinutes(beat)
  const over = total - salesman.shiftMinutes

  const columns = useMemo((): Column<Stop>[] => {
    return [
      {
        id: 'seq',
        header: t('stop'),
        cell: ({ visit }) => f.number(visit.seq),
        width: 60,
        align: 'end',
      },
      {
        id: 'shop',
        header: t('shop'),
        cell: ({ shop, visit }) => (shop ? f.pick(shop.name, shop.nameBn) : visit.shopId),
        width: 190,
      },
      {
        id: 'importance',
        header: t('importance'),
        cell: ({ shop }) => shop && t(`common:importance.${shop.importance}`),
        width: 95,
      },
      {
        id: 'arrive',
        header: t('arrive'),
        cell: ({ visit }) => f.clock(visit.arrive),
        width: 90,
        align: 'end',
      },
      {
        id: 'leave',
        header: t('leave'),
        cell: ({ visit }) => f.clock(visit.depart),
        width: 90,
        align: 'end',
      },
      {
        id: 'travel',
        header: t('travelMinutes'),
        cell: ({ visit }) => f.duration(visit.travelMinutesFromPrev),
        width: 100,
        align: 'end',
      },
      {
        id: 'visit',
        header: t('visitMinutes'),
        cell: ({ visit }) => f.duration(visit.visitMinutes),
        width: 90,
        align: 'end',
      },
    ]
  }, [t, f])

  return (
    <>
      <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-2">
        {[
          [t('summary.visits'), f.number(beat.visits.length)],
          [t('summary.travel'), f.duration(beat.totalTravelMinutes)],
          [t('summary.atShops'), f.duration(beat.totalVisitMinutes)],
          [
            t('summary.total'),
            `${f.duration(total)} ${t('summary.ofShift', { shift: f.duration(salesman.shiftMinutes) })}`,
          ],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      {!beat.feasible && (
        <Alert className="mb-3 border-warning/40 bg-warning-surface">
          <TriangleAlertIcon />
          <AlertDescription className="text-foreground">
            {t('infeasible', { over: f.duration(Math.max(1, over)) })}
          </AlertDescription>
        </Alert>
      )}
      {beat.source === 'fallback' && (
        <Alert className="mb-3">
          <InfoIcon />
          <AlertDescription>{t('fallbackHelp')}</AlertDescription>
        </Alert>
      )}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1fr_26rem]">
        <div className="flex min-h-80 flex-col gap-1.5">
          <div className="min-h-0 flex-1">
            <Suspense fallback={<Skeleton className="size-full min-h-72" />}>
              <RouteMap
                depot={depot}
                stops={stops}
                color={territory?.color ?? '#008DF9'}
                activeSeq={activeSeq}
                onStop={selectStop}
              />
            </Suspense>
          </div>
          <p className="text-xs text-muted-foreground">{t('estimate')}</p>
        </div>
        <Tabs defaultValue="timeline" className="min-h-96 min-w-0">
          <TabsList>
            <TabsTrigger value="timeline">{t('timeline')}</TabsTrigger>
            <TabsTrigger value="table">{t('table')}</TabsTrigger>
          </TabsList>
          <TabsContent
            value="timeline"
            className="min-h-0 flex-1 overflow-y-auto rounded-md border bg-card p-2"
          >
            <RouteTimeline stops={stops} activeSeq={activeSeq} onStop={selectStop} />
          </TabsContent>
          <TabsContent value="table" className="min-h-0 flex-1">
            <DataTable
              label={t('routeTitle', { date: f.date(beat.date) })}
              columns={columns}
              source={localRows(stops)}
              getRowId={({ visit }) => String(visit.seq)}
              rowName={({ shop, visit }) => (shop ? f.pick(shop.name, shop.nameBn) : visit.shopId)}
              onOpenRow={({ visit }) => selectStop(visit.seq)}
              activeRowId={activeSeq === undefined ? undefined : String(activeSeq)}
              rowHeight={36}
              className="h-full min-h-96"
            />
          </TabsContent>
        </Tabs>
      </div>
    </>
  )
}
