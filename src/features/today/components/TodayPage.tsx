import { Link } from '@tanstack/react-router'
import { CoffeeIcon, MapPinIcon, MapPinOffIcon, UserRoundXIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TodayView } from '@/shared/api/generated/model'
import { ApiError } from '@/shared/api/http'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { numberTypeColor } from '@/shared/lib/number-type'
import { useConnectivity } from '@/shared/state/connectivity'
import { buttonVariants } from '@/shared/ui/button'
import { useMyToday } from '../api'
import { monthElapsed, stopsOf, type TodayStop } from '../lib/stops'

export function TodayPage() {
  const { t } = useTranslation('today')
  const f = useFormat()
  const query = useMyToday()
  const servedFromCache = useConnectivity((s) => s.savedAt)
  const saved = servedFromCache ?? new Date(query.dataUpdatedAt).toISOString()
  if (query.error instanceof ApiError && query.error.status === 403) {
    return <EmptyState icon={UserRoundXIcon} title={t('notSalesman')} />
  }
  return (
    <div className="mx-auto max-w-2xl">
      <QueryView query={query}>
        {(view) => (
          <>
            <PageHeader
              title={t('title')}
              description={f.date(view.date, { weekday: 'long', day: 'numeric', month: 'long' })}
            />
            <View view={view} />
            <p className="mt-4 text-center text-xs text-muted-foreground">
              {t('savedAt', { time: f.dateTime(saved) })}
            </p>
          </>
        )}
      </QueryView>
    </div>
  )
}

function View({ view }: { view: TodayView }) {
  const { t } = useTranslation('today')
  const f = useFormat()
  const stops = stopsOf(view)
  const { beat, salesman, date } = view
  const last = stops.at(-1)
  return (
    <div className="space-y-4">
      <MonthProgress view={view} />
      {beat && last ? (
        <Panel
          flush
          title={t('route')}
          description={[
            t('summary', { n: f.number(stops.length), time: f.clock(last.visit.depart) }),
            t('travel', { time: f.duration(beat.totalTravelMinutes) }),
          ].join(' · ')}
          actions={
            <Link
              to="/beats/$salesmanId/$date"
              params={{ salesmanId: salesman.id, date }}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('seeRoute')}
            </Link>
          }
        >
          <ol className="divide-y border-t">
            {stops.map((s) => (
              <Stop key={s.visit.seq} stop={s} />
            ))}
          </ol>
        </Panel>
      ) : (
        <section className="rounded-md border bg-card">
          <EmptyState icon={CoffeeIcon} title={t('dayOff')}>
            {t('dayOffHelp')}
          </EmptyState>
        </section>
      )}
    </div>
  )
}

function MonthProgress({ view: { monthTarget, monthActual, date } }: { view: TodayView }) {
  const { t } = useTranslation('today')
  const f = useFormat()
  if (!monthTarget || !monthActual) return null
  const done = monthActual.value / Math.max(1, monthTarget.value)
  const elapsed = monthElapsed(date)
  return (
    <Panel
      title={t('month')}
      actions={
        <Link to="/targets" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {t('seeTargets')}
        </Link>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <NumberWithMeta {...monthActual} />
        <NumberWithMeta {...monthTarget} />
      </div>
      <div aria-hidden className="relative mt-3 h-2 rounded-full bg-muted">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.min(1, done) * 100}%`,
            background: numberTypeColor('actual_sales'),
          }}
        />
        <div
          className="absolute -inset-y-1 w-0.5 bg-foreground"
          style={{ left: `${elapsed * 100}%` }}
        />
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {t('monthHelp', { p: f.percent(done), elapsed: f.percent(elapsed) })}
      </p>
    </Panel>
  )
}

function Stop({ stop: { visit, shop, target } }: { stop: TodayStop }) {
  const { t } = useTranslation(['today', 'common'])
  const f = useFormat()
  const name = shop ? f.pick(shop.name, shop.nameBn) : visit.shopId
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="w-14 shrink-0">
        <span className="block font-semibold">{f.clock(visit.arrive)}</span>
        <span className="text-xs text-muted-foreground">{f.duration(visit.visitMinutes)}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {f.number(visit.seq)}. {name}
        </p>
        <p className="text-xs text-muted-foreground">
          {shop && `${t(`common:shopType.${shop.type}`)} · ${shop.code}`}
        </p>
        {target && (
          <p className="mt-0.5 flex items-baseline gap-1 text-xs">
            {t('target')}: <NumberWithMeta {...target} variant="cell" className="items-start" />
          </p>
        )}
      </div>
      {shop?.location ? (
        // geo: opens the phone's own map app and works without a connection.
        <a
          href={`geo:${shop.location.lat},${shop.location.lng}?q=${shop.location.lat},${shop.location.lng}`}
          aria-label={t('directionsTo', { name })}
          className={buttonVariants({ variant: 'outline' })}
        >
          <MapPinIcon />
          {t('directions')}
        </a>
      ) : (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <MapPinOffIcon aria-hidden className="size-4" />
          {t('noLocation')}
        </span>
      )}
    </li>
  )
}
