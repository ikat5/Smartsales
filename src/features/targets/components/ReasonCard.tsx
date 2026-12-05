import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { BilingualText } from '@/shared/api/generated/model'
import { useLanguage } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'

/** The reason in plain words. The other language is one press away, to read it out to the salesman. */
export function ReasonCard({ text, footer }: { text: BilingualText; footer?: string }) {
  const { t } = useTranslation('targets')
  const own = useLanguage()
  const [swapped, setSwapped] = useState(false)
  const shown = swapped ? (own === 'bn' ? 'en' : 'bn') : own
  return (
    <div className="rounded-md bg-info-surface p-3">
      <p lang={shown} className="leading-relaxed">
        {text[shown]}
      </p>
      <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{footer}</span>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={swapped}
          onClick={() => setSwapped(!swapped)}
        >
          {t('detail.otherLanguage')}
        </Button>
      </div>
    </div>
  )
}
