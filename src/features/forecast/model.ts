import { z } from 'zod'
import type { ForecastOut } from '@/shared/api/generated/backend/model'

export const SCENARIOS = ['cold', 'normal', 'mild'] as const
export type Scenario = (typeof SCENARIOS)[number]

export const forecastSearch = z.object({
  product: z.coerce.number().int().positive().optional().catch(undefined),
  district: z.string().optional().catch(undefined),
  scenario: z.enum(SCENARIOS).optional().catch(undefined),
})
export type ForecastSearch = z.infer<typeof forecastSearch>

export interface MonthTotal {
  month: string
  p50: number
  /** Only for one district: quantiles of different districts do not add up. */
  p10?: number
  p90?: number
}

/** Rows of one product (and maybe one district) to one value per month, nearest horizon first. */
export function byMonth(rows: readonly ForecastOut[]): MonthTotal[] {
  const nearest = new Map<string, number>()
  for (const r of rows) nearest.set(r.month, Math.min(nearest.get(r.month) ?? r.horizon, r.horizon))
  const kept = rows.filter((r) => r.horizon === nearest.get(r.month))
  const single = new Set(kept.map((r) => r.district)).size === 1
  const months = [...new Set(kept.map((r) => r.month))].sort()
  return months.map((month) => {
    const of = kept.filter((r) => r.month === month)
    const p50 = of.reduce((n, r) => n + r.demand.value, 0)
    const only = of[0]
    return single && only?.demand.range
      ? { month, p50, p10: only.demand.range.p10, p90: only.demand.range.p90 }
      : { month, p50 }
  })
}
