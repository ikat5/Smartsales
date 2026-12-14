import { ArrowRightIcon } from 'lucide-react'
import { cn } from 'cn'
import { useTranslation } from 'react-i18next'
import { useFormat } from '@/shared/i18n/useFormat'

interface CompareCardProps {
  title: string
  before: number
  after: number
  /** Written after each number, e.g. "km" or "BDT". */
  unit: string
  /** Lower is better for costs and distances, higher for coverage. */
  better: 'lower' | 'higher'
  beforeLabel?: string
  afterLabel?: string
  digits?: number
}

/** Today's value, the planned value and how much better or worse that is, at a glance. */
export function CompareCard({
  title,
  before,
  after,
  unit,
  better,
  beforeLabel,
  afterLabel,
  digits = 0,
}: CompareCardProps) {
  const { t } = useTranslation()
  const f = useFormat()
  const n = (v: number) => f.number(v, { maximumFractionDigits: digits })
  const change = before === 0 ? 0 : (after - before) / Math.abs(before)
  const good = better === 'lower' ? after < before : after > before
  const same = Math.abs(change) < 0.005
  return (
    <section className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-card">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <div className="flex items-end gap-3">
        <div>
          <p className="text-xs text-muted-foreground">{beforeLabel ?? t('compare.today')}</p>
          <p className="text-lg text-muted-foreground tabular-nums line-through decoration-1">
            {n(before)} <span className="text-xs">{unit}</span>
          </p>
        </div>
        <ArrowRightIcon aria-hidden className="mb-1.5 size-4 text-muted-foreground" />
        <div>
          <p className="text-xs text-muted-foreground">{afterLabel ?? t('compare.plan')}</p>
          <p className="text-2xl font-semibold tabular-nums">
            {n(after)} <span className="text-sm font-normal">{unit}</span>
          </p>
        </div>
      </div>
      <p
        className={cn(
          'w-fit rounded-full px-2 py-0.5 text-xs font-medium',
          same
            ? 'bg-muted text-muted-foreground'
            : good
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300',
        )}
      >
        {same
          ? t('compare.same')
          : t(good ? 'compare.better' : 'compare.worse', {
              // A change of a percentage is told in points: 19 % to 97 % is 78 points, not 419 %.
              n:
                unit === '%'
                  ? t('compare.points', { n: n(Math.abs(after - before)) })
                  : f.percent(Math.abs(change)),
            })}
      </p>
    </section>
  )
}
