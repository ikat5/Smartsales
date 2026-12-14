import { InfoIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * The one data-honesty label of every page (user's choice, 2026-12-14): all numbers in this demo
 * tenant are SYNTHETIC or ASSUMPTION, so pages carry this line instead of a chip on each figure.
 */
export function DemoNotice() {
  const { t } = useTranslation()
  return (
    <p className="flex items-center gap-2 border-b bg-muted/50 px-4 py-1.5 text-xs text-muted-foreground md:px-5">
      <InfoIcon aria-hidden className="size-3.5 shrink-0" />
      {t('demoNotice')}
    </p>
  )
}
