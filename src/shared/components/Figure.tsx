import { cn } from 'cn'
import { useTranslation } from 'react-i18next'
import type { Measured, SourceLabel } from '@/shared/api/generated/backend/model'
import type { NumberType, Period } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { Badge } from '@/shared/ui/badge'
import { TypeBadge } from './TypeBadge'

const BUSINESS: Partial<Record<Measured['type'], NumberType>> = {
  historical_target: 'historical_target',
  actual_sales: 'actual_sales',
  forecast_demand: 'forecast',
  approved_target: 'approved_target',
  feasible_production: 'feasible_production',
}

/** A snapshot is one day; the shared date formatter knows day, week and month. */
export const toPeriod = (p: Measured['period']): Period => ({
  ...p,
  grain: p.grain === 'snapshot' ? 'day' : p.grain,
})

/** The data-honesty label, shown as written (SYNTHETIC, ASSUMPTION, ...), never translated. */
export function SourceChip({ label, className }: { label: SourceLabel; className?: string }) {
  const { t } = useTranslation()
  return (
    <Badge
      variant={label === 'PARTNER' || label === 'PUBLIC_DATASET' ? 'secondary' : 'outline'}
      title={t('figure.sourceHint')}
      className={cn('font-mono text-[10px] tracking-wide', className)}
    >
      {label}
    </Badge>
  )
}

/** Value and unit, with the digits the reader chose. Large values have no decimals. */
export function useFigureText() {
  const f = useFormat()
  return (m: Pick<Measured, 'value' | 'unit'>) =>
    `${f.number(m.value, { maximumFractionDigits: Math.abs(m.value) >= 100 ? 0 : 2 })} ${m.unit}`
}

interface FigureProps {
  m: Measured
  /** stat: big number with type, period and source. cell: compact, the rest in the tooltip. */
  variant?: 'stat' | 'cell'
  className?: string
}

/** A backend number. Type, period, unit and source always travel with the value. */
export function Figure({ m, variant = 'stat', className }: FigureProps) {
  const { t } = useTranslation()
  const f = useFormat()
  const text = useFigureText()
  const type = BUSINESS[m.type]
  const typeText = type ? t(`numberType.${type}`) : t(`figure.${m.type as 'metric' | 'parameter'}`)
  const range = m.range ? f.range(m.range.p10, m.range.p90) : null
  const meta = [typeText, f.period(toPeriod(m.period)), `${m.source.label}: ${m.source.ref}`].join(
    ' · ',
  )

  if (variant === 'cell') {
    return (
      <span title={meta} className={cn('inline-flex flex-col items-end leading-tight', className)}>
        <span className="tabular-nums">
          {text(m)}
          <span className="sr-only"> {meta}</span>
        </span>
        {range && <span className="text-xs text-muted-foreground tabular-nums">{range}</span>}
      </span>
    )
  }

  return (
    <div className={className}>
      <p className="text-2xl font-semibold tracking-tight tabular-nums">
        {f.number(m.value, { maximumFractionDigits: Math.abs(m.value) >= 100 ? 0 : 2 })}
        <span className="ml-1.5 text-sm font-normal tracking-normal text-muted-foreground">
          {m.unit}
        </span>
      </p>
      {range && (
        <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
          <span className="sr-only">{t('meta.range')}: </span>
          {range}
        </p>
      )}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {type ? <TypeBadge type={type} /> : <span>{typeText}</span>}
        <span title={meta}>{f.period(toPeriod(m.period))}</span>
      </p>
    </div>
  )
}
