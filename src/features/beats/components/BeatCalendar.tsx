import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { InfoIcon, TriangleAlertIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Beat, Salesman } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { addDays } from '@/shared/lib/dates'
import { dayMinutes } from '../model'

interface BeatCalendarProps {
  start: string
  days: number
  today: string
  salesman: Salesman
  beats: readonly Beat[]
}

export function BeatCalendar({ start, days, today, salesman, beats }: BeatCalendarProps) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const byDate = new Map(beats.map((b) => [b.date, b]))
  return (
    <ol className="grid gap-2 sm:grid-cols-4 lg:grid-cols-7">
      {Array.from({ length: days }, (_, i) => addDays(start, i)).map((date) => {
        const beat = byDate.get(date)
        const isToday = date === today
        const label = (
          <span
            className={cn(
              'flex items-baseline justify-between text-xs',
              isToday ? 'font-semibold text-primary' : 'text-muted-foreground',
            )}
          >
            <span>{f.date(date, { weekday: 'short' })}</span>
            <span>{isToday ? t('today') : f.date(date, { day: 'numeric', month: 'short' })}</span>
          </span>
        )
        if (!beat) {
          return (
            <li
              key={date}
              className="rounded-md border border-dashed p-2.5 text-muted-foreground lg:min-h-24"
            >
              {label}
              <span className="mt-1 block text-xs">{t('dayOff')}</span>
            </li>
          )
        }
        const minutes = dayMinutes(beat)
        return (
          <li key={date}>
            <Link
              to="/beats/$salesmanId/$date"
              params={{ salesmanId: salesman.id, date }}
              aria-label={`${t('openDay', { date: f.date(date) })}. ${t('visits', { n: f.number(beat.visits.length) })}, ${f.duration(minutes)}${beat.feasible ? '' : `, ${t('overShift')}`}`}
              className={cn(
                'block h-full rounded-md border bg-card p-2.5 outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring lg:min-h-24',
                isToday && 'border-primary',
              )}
            >
              {label}
              <span className="mt-1 block font-medium">
                {t('visits', { n: f.number(beat.visits.length) })}
              </span>
              <span
                aria-hidden
                className="my-1.5 block h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <span
                  className={cn(
                    'block h-full rounded-full',
                    beat.feasible ? 'bg-primary' : 'bg-warning',
                  )}
                  style={{ width: `${Math.min(100, (minutes / salesman.shiftMinutes) * 100)}%` }}
                />
              </span>
              <span className="block text-xs text-muted-foreground">{f.duration(minutes)}</span>
              {!beat.feasible && (
                <span className="mt-1 flex items-center gap-1 text-xs font-medium text-warning">
                  <TriangleAlertIcon aria-hidden className="size-3.5" />
                  {t('overShift')}
                </span>
              )}
              {beat.source !== 'optimized' && (
                <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <InfoIcon aria-hidden className="size-3.5" />
                  {t(beat.source)}
                </span>
              )}
            </Link>
          </li>
        )
      })}
    </ol>
  )
}
