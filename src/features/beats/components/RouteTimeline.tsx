import { cn } from 'cn'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormat } from '@/shared/i18n/useFormat'
import type { Stop } from '../model'

interface RouteTimelineProps {
  stops: readonly Stop[]
  activeSeq?: number
  onStop: (seq: number) => void
}

export function RouteTimeline({ stops, activeSeq, onStop }: RouteTimelineProps) {
  const { t } = useTranslation(['beats', 'common'])
  const f = useFormat()
  const active = useRef<HTMLLIElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [activeSeq])
  return (
    <ol className="relative">
      {stops.map(({ visit, shop }) => {
        const name = shop ? f.pick(shop.name, shop.nameBn) : visit.shopId
        const isActive = visit.seq === activeSeq
        return (
          <li key={visit.seq} ref={isActive ? active : undefined}>
            <p className="flex items-center pl-[4.6rem] text-xs text-muted-foreground">
              <span aria-hidden className="mr-5 h-5 w-px bg-border" />
              {f.duration(visit.travelMinutesFromPrev)}
            </p>
            <button
              type="button"
              aria-pressed={isActive}
              aria-label={t('showStop', { n: f.number(visit.seq), name })}
              onClick={() => onStop(visit.seq)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring',
                isActive && 'bg-accent',
              )}
            >
              <span className="w-13 shrink-0 text-right text-xs tabular-nums">
                {f.clock(visit.arrive)}
              </span>
              <span
                aria-hidden
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums',
                  isActive ? 'border-primary bg-primary text-primary-foreground' : 'bg-card',
                )}
              >
                {f.number(visit.seq)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{name}</span>
                <span className="block text-xs text-muted-foreground">
                  {t('visitMinutes')}: {f.duration(visit.visitMinutes)}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
