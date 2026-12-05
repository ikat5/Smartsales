import type { DigitPref, Locale, Period, Unit } from '@/shared/api/generated/model'

export interface FormatContext {
  language: Locale
  digits: DigitPref
}

const TIME_ZONE = 'Asia/Dhaka'

// bn-BD groups as lakh and crore (7,19,817); English keeps thousands (719,817).
const numberLocale = (c: FormatContext) => (c.language === 'bn' ? 'bn-BD' : 'en-GB')

export function formatNumber(
  value: number,
  c: FormatContext,
  options: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(numberLocale(c), {
    maximumFractionDigits: 0,
    numberingSystem: c.digits,
    ...options,
  }).format(value)
}

export function formatPercent(fraction: number, c: FormatContext, fractionDigits = 0): string {
  return formatNumber(fraction, c, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
}

export function formatSigned(value: number, c: FormatContext, options?: Intl.NumberFormatOptions) {
  return formatNumber(value, c, { signDisplay: 'exceptZero', ...options })
}

/** Estimates are shown to three significant digits; more would claim precision the model does not have. */
export function roundEstimate(value: number): number {
  return value === 0 ? 0 : Number(value.toPrecision(3))
}

export function formatRange(low: number, high: number, c: FormatContext): string {
  return `${formatNumber(roundEstimate(low), c)}–${formatNumber(roundEstimate(high), c)}`
}

const CRORE = { en: 'crore', bn: 'কোটি' }
const LAKH = { en: 'lakh', bn: 'লাখ' }

/** Short money as people in Bangladesh say it: ৳12.4 crore, ৳3.2 lakh, ৳8,500. */
export function formatMoney(value: number, c: FormatContext): string {
  const abs = Math.abs(value)
  const scaled = (divisor: number, word: string) =>
    `৳${formatNumber(value / divisor, c, { maximumFractionDigits: abs / divisor >= 100 ? 0 : 1 })} ${word}`
  if (abs >= 1e7) return scaled(1e7, CRORE[c.language])
  if (abs >= 1e5) return scaled(1e5, LAKH[c.language])
  return `৳${formatNumber(value, c)}`
}

export function formatDuration(minutes: number, c: FormatContext): string {
  const total = Math.round(minutes)
  const h = Math.floor(total / 60)
  const m = total % 60
  const [hour, minute] = c.language === 'bn' ? ['ঘণ্টা', 'মিনিট'] : ['h', 'min']
  const parts = [
    h > 0 && `${formatNumber(h, c)} ${hour}`,
    (m > 0 || h === 0) && `${formatNumber(m, c)} ${minute}`,
  ]
  return parts.filter(Boolean).join(' ')
}

/** Value only; the unit is printed by the caller except where it is part of the notation (money, durations). */
export function formatMeasure(value: number, unit: Unit, c: FormatContext): string {
  if (unit === 'BDT') return formatMoney(value, c)
  if (unit === 'minutes') return formatDuration(value, c)
  if (unit === 'km') return formatNumber(value, c, { maximumFractionDigits: 1 })
  return formatNumber(value, c)
}

export const unitIsInValue = (unit: Unit) => unit === 'BDT' || unit === 'minutes'

const toDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00+06:00` : iso)

export function formatDate(
  iso: string,
  c: FormatContext,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  return new Intl.DateTimeFormat(numberLocale(c), {
    timeZone: TIME_ZONE,
    numberingSystem: c.digits,
    ...options,
  }).format(toDate(iso))
}

/** Bangla puts the part of the day first ("বিকাল ৪:৪১"); the locale data only offers "৪:৪১ PM". */
function formatTime(iso: string, c: FormatContext): string {
  const time = { hour: 'numeric', minute: '2-digit' } as const
  if (c.language !== 'bn') return formatDate(iso, c, time)
  const parts = new Intl.DateTimeFormat('bn-BD', {
    timeZone: TIME_ZONE,
    numberingSystem: c.digits,
    dayPeriod: 'short',
    ...time,
  }).formatToParts(toDate(iso))
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${part('dayPeriod')} ${part('hour')}:${part('minute')}`
}

export function formatDateTime(iso: string, c: FormatContext): string {
  return `${formatDate(iso, c)}, ${formatTime(iso, c)}`
}

export function formatPeriod(period: Period, c: FormatContext): string {
  if (period.start === period.end) return formatDate(period.start, c)
  if (period.grain === 'month' && period.start.slice(0, 7) === period.end.slice(0, 7)) {
    return formatDate(period.start, c, { month: 'short', year: 'numeric' })
  }
  if (period.grain === 'month') {
    const month = { month: 'short', year: 'numeric' } as const
    return `${formatDate(period.start, c, month)} – ${formatDate(period.end, c, month)}`
  }
  return `${formatDate(period.start, c, { day: 'numeric', month: 'short' })} – ${formatDate(period.end, c)}`
}

/** "14:05" as a local clock time in the reader's digits. */
export function formatClock(hhmm: string, c: FormatContext): string {
  return formatTime(`2000-01-01T${hhmm}:00+06:00`, c)
}

const BANGLA_ZERO = 0x09e6

/** People type numbers with either keyboard. */
export const toLatinDigits = (text: string) =>
  text.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BANGLA_ZERO))

/** Reads a whole number typed with either digits, with or without grouping commas. Returns null for anything else. */
export function parseWholeNumber(text: string): number | null {
  const latin = toLatinDigits(text).replace(/[,\s]/g, '')
  return /^\d{1,12}$/.test(latin) ? Number(latin) : null
}
