import type { Period } from '@/shared/api/generated/model'

/** Dates are handled as YYYY-MM-DD strings; UTC arithmetic keeps them free of time-zone shifts. */
export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** 0 = Sunday … 5 = Friday, 6 = Saturday */
export const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()

/** The working week in Bangladesh sales teams runs Saturday to Thursday. */
export const startOfWeek = (iso: string) => addDays(iso, -((weekday(iso) + 1) % 7))

export function addMonths(month: string, n: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

export function monthPeriod(month: string): Period {
  return { start: `${month}-01`, end: addDays(`${addMonths(month, 1)}-01`, -1), grain: 'month' }
}
