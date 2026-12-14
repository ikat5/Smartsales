import { cn } from 'cn'
import { useTranslation } from 'react-i18next'
import type { Measured } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { roundEstimate, unitIsInValue } from '@/shared/lib/format'
import { ConfidenceChip } from './ConfidenceChip'
import { RangeText } from './RangeText'
import { TypeBadge } from './TypeBadge'

interface NumberWithMetaProps extends Measured {
  /**
   * stat: value with type, period, unit and source written out.
   * cell: for table columns whose header already names the type; the rest is in the tooltip and for screen readers.
   */
  variant?: 'stat' | 'cell'
  /** Show every digit, for places where numbers must add up on screen. */
  exact?: boolean
  className?: string
}

export function NumberWithMeta({
  variant = 'stat',
  exact = false,
  className,
  ...m
}: NumberWithMetaProps) {
  const { t } = useTranslation()
  const f = useFormat()
  const value = f.measure(
    m.type === 'forecast' && !exact ? roundEstimate(m.value) : m.value,
    m.unit,
  )
  const unit = unitIsInValue(m.unit) ? null : t(`unit.${m.unit}`)
  // The backend's data-honesty label (SYNTHETIC, ASSUMPTION, ...) is shown as written, never translated.
  const origin = m.source.label ?? (m.source.kind && t(`sourceKind.${m.source.kind}`))
  const source = origin ? `${origin}: ${m.source.ref}` : m.source.ref

  if (variant === 'cell') {
    const meta = [t(`numberType.${m.type}`), f.period(m.period), unit, source]
      .filter(Boolean)
      .join(' · ')
    return (
      <span title={meta} className={cn('inline-flex flex-col items-end leading-tight', className)}>
        <span className="tabular-nums">
          {value}
          <span className="sr-only"> {meta}</span>
        </span>
        {m.range && (
          <span className="text-xs">
            <RangeText range={m.range} unit={m.unit} />
          </span>
        )}
      </span>
    )
  }

  return (
    <div className={className}>
      <p className="text-2xl font-semibold tracking-tight tabular-nums">
        {value}
        {unit && (
          <span className="ml-1.5 text-sm font-normal tracking-normal text-muted-foreground">
            {unit}
          </span>
        )}
      </p>
      {(m.range ?? m.confidence) && (
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3">
          {m.range && <RangeText range={m.range} unit={m.unit} />}
          {m.confidence && <ConfidenceChip level={m.confidence} />}
        </p>
      )}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <TypeBadge type={m.type} />
        <span>{f.period(m.period)}</span>
        {unitIsInValue(m.unit) && <span>{t(`unit.${m.unit}`)}</span>}
        <span title={m.source.runId && `${t('meta.run')}: ${m.source.runId}`}>{source}</span>
      </p>
    </div>
  )
}
