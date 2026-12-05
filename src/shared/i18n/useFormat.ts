import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Locale, Period, Unit } from '@/shared/api/generated/model'
import { districtLabel } from '@/shared/geo/districts'
import * as f from '@/shared/lib/format'
import { usePrefs } from '@/shared/state/prefs'

export function useLanguage(): Locale {
  return useTranslation().i18n.resolvedLanguage === 'bn' ? 'bn' : 'en'
}

/** Formatters bound to the reader's language and digit preference. */
export function useFormat() {
  const language = useLanguage()
  const digits = usePrefs((s) => s.digits)
  return useMemo(() => {
    const c: f.FormatContext = { language, digits }
    return {
      context: c,
      language,
      number: (v: number, o?: Intl.NumberFormatOptions) => f.formatNumber(v, c, o),
      percent: (v: number, fractionDigits?: number) => f.formatPercent(v, c, fractionDigits),
      signed: (v: number, o?: Intl.NumberFormatOptions) => f.formatSigned(v, c, o),
      range: (lo: number, hi: number) => f.formatRange(lo, hi, c),
      measure: (v: number, unit: Unit) => f.formatMeasure(v, unit, c),
      money: (v: number) => f.formatMoney(v, c),
      duration: (v: number) => f.formatDuration(v, c),
      date: (iso: string, o?: Intl.DateTimeFormatOptions) => f.formatDate(iso, c, o),
      dateTime: (iso: string) => f.formatDateTime(iso, c),
      period: (p: Period) => f.formatPeriod(p, c),
      clock: (hhmm: string) => f.formatClock(hhmm, c),
      district: (name: string) => districtLabel(name, language),
      /** Picks the Bangla variant of a bilingual API field when the reader uses Bangla. */
      pick: (en: string, bn: string | undefined) => (language === 'bn' ? (bn ?? en) : en),
    }
  }, [language, digits])
}

export type Format = ReturnType<typeof useFormat>
