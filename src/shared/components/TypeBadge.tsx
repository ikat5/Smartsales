import { useTranslation } from 'react-i18next'
import type { NumberType } from '@/shared/api/generated/model'
import { numberTypeColor } from '@/shared/lib/number-type'

/** Names which of the five kinds of number this is. */
export function TypeBadge({ type }: { type: NumberType }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-[2px]"
        style={{ background: numberTypeColor(type) }}
      />
      {t(`numberType.${type}`)}
    </span>
  )
}
