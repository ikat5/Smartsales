import { useTranslation } from 'react-i18next'
import { useLanguage } from '@/shared/i18n/useFormat'
import { usePrefs } from '@/shared/state/prefs'
import { Button } from '@/shared/ui/button'
import { useChangePreferences } from './session'

export function LanguageToggle() {
  const { t } = useTranslation()
  const language = useLanguage()
  const { changeLanguage } = useChangePreferences()
  const other = language === 'bn' ? 'en' : 'bn'
  return (
    <Button
      variant="ghost"
      onClick={() => changeLanguage(other)}
      aria-label={`${t('topbar.language')}: ${other === 'bn' ? 'বাংলা' : 'English'}`}
    >
      {/* Named in its own language so it can be found by someone who cannot read the current one. */}
      <span lang={other}>{other === 'bn' ? 'বাংলা' : 'English'}</span>
    </Button>
  )
}

export function DigitToggle() {
  const { t } = useTranslation()
  const digits = usePrefs((s) => s.digits)
  const { changeDigits } = useChangePreferences()
  const other = digits === 'beng' ? 'latn' : 'beng'
  const sample = other === 'beng' ? '১২৩' : '123'
  return (
    <Button
      variant="ghost"
      onClick={() => changeDigits(other)}
      aria-label={`${t('topbar.digits')}: ${sample}`}
    >
      {sample}
    </Button>
  )
}
