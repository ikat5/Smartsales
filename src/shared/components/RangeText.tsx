import { useTranslation } from 'react-i18next'
import type { Range, Unit } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'

/** The P10–P90 range as "1,200–1,450". */
export function RangeText({ range, unit }: { range: Range; unit: Unit }) {
  const { t } = useTranslation()
  const f = useFormat()
  const text =
    unit === 'BDT' ? `${f.money(range.p10)}–${f.money(range.p90)}` : f.range(range.p10, range.p90)
  return (
    <span
      title={t('meta.rangeHint')}
      className="whitespace-nowrap text-muted-foreground tabular-nums"
    >
      <span className="sr-only">{t('meta.range')}: </span>
      {text}
    </span>
  )
}
