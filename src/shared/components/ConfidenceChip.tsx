import { cn } from 'cn'
import { SignalHighIcon, SignalLowIcon, SignalMediumIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Confidence } from '@/shared/api/generated/model'

const LOOK = {
  high: { icon: SignalHighIcon, className: 'text-conf-high' },
  medium: { icon: SignalMediumIcon, className: 'text-conf-medium' },
  low: { icon: SignalLowIcon, className: 'text-conf-low font-medium' },
} as const

export function ConfidenceChip({ level, short = false }: { level: Confidence; short?: boolean }) {
  const { t } = useTranslation()
  const { icon: Icon, className } = LOOK[level]
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs whitespace-nowrap', className)}>
      <Icon aria-hidden className="size-4" strokeWidth={2.5} />
      {short ? t(`confidenceShort.${level}`) : t(`confidence.${level}`)}
    </span>
  )
}
