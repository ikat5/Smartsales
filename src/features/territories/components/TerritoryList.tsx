import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { LockIcon, TriangleAlertIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useById, useSalesmen } from '@/entities/territory/territory'
import type { Territory } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { buttonVariants } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'

interface TerritoryListProps {
  territories: readonly Territory[]
  selectedId?: string
  onSelect: (id: string | undefined) => void
}

/** Doubles as the colour legend of the map and does everything a click on the map does. */
export function TerritoryList({ territories, selectedId, onSelect }: TerritoryListProps) {
  const { t } = useTranslation('territories')
  const f = useFormat()
  const salesmen = useSalesmen()
  const salesman = useById(salesmen.data)
  const [text, setText] = useState('')
  const selected = useRef<HTMLLIElement>(null)
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])
  const query = text.trim().toLowerCase()
  const visible = territories.filter(
    (x) =>
      !query ||
      x.name.toLowerCase().includes(query) ||
      salesman(x.salesmanId)?.name.toLowerCase().includes(query),
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Input
        type="search"
        aria-label={t('find')}
        placeholder={t('find')}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <ul className="-mx-4 min-h-0 flex-1 divide-y overflow-y-auto border-t">
        {visible.map((x) => {
          const person = salesman(x.salesmanId)
          const shift = person?.shiftMinutes ?? 480
          const open = x.id === selectedId
          const over =
            x.workload.medianDayMinutes > shift
              ? 'overShift'
              : x.workload.worstDayMinutes > shift
                ? 'longestOver'
                : null
          return (
            <li key={x.id} ref={open ? selected : undefined} className={cn(open && 'bg-accent')}>
              <button
                type="button"
                aria-expanded={open}
                aria-label={t('showOnMap', { name: x.name })}
                onClick={() => onSelect(open ? undefined : x.id)}
                className="flex w-full items-center gap-3 px-4 py-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span
                  aria-hidden
                  className="size-3 shrink-0 rounded-[3px] ring-1 ring-foreground/20"
                  style={{ background: x.color }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="truncate">{x.name}</span>
                    {x.locked && (
                      <LockIcon
                        aria-label={t('locked')}
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    )}
                    {over === 'overShift' && (
                      <TriangleAlertIcon
                        aria-label={t('overShift', { shift: f.duration(shift) })}
                        className="size-3.5 shrink-0 text-warning"
                      />
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {person?.name ?? t('noSalesman')}
                  </span>
                </span>
                <span className="text-xs whitespace-nowrap text-muted-foreground">
                  {t('shops', { n: f.number(x.shopCount) })}
                </span>
              </button>
              {open && (
                <div className="space-y-2 px-4 pb-3 pl-10">
                  <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-xs">
                    <dt>{t('medianDay')}</dt>
                    <dd>{f.duration(x.workload.medianDayMinutes)}</dd>
                    <dt>{t('worstDay')}</dt>
                    <dd>{f.duration(x.workload.worstDayMinutes)}</dd>
                    <dt>{t('visitsPerWeek')}</dt>
                    <dd>{f.number(x.workload.visitsPerWeek)}</dd>
                  </dl>
                  {over && (
                    <p className="text-xs text-warning">{t(over, { shift: f.duration(shift) })}</p>
                  )}
                  <Link
                    to="/territories/$territoryId"
                    params={{ territoryId: x.id }}
                    className={buttonVariants({ size: 'sm', variant: 'outline' })}
                  >
                    {t('openDetails')}
                  </Link>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
