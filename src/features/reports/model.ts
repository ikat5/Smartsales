import { z } from 'zod'
import {
  FairnessDimension,
  KpiKey,
  type FairnessReport,
  type FairnessRow,
  type KpiSeries,
} from '@/shared/api/generated/model'

export const fairnessSearch = z.object({
  by: z.enum(FairnessDimension).optional().catch(undefined),
})

export interface JudgedRow extends FairnessRow {
  difference: number
  verdict: 'harder' | 'easier' | 'normal'
}

/** Groups furthest from the average first. Differences inside the tolerance are noise, not unfairness. */
export function judge({ rows, overallTargetToActual, tolerance }: FairnessReport): JudgedRow[] {
  return rows
    .map((row): JudgedRow => {
      const difference = row.targetToActual / overallTargetToActual - 1
      const verdict =
        Math.abs(difference) <= tolerance ? 'normal' : difference > 0 ? 'harder' : 'easier'
      return { ...row, difference, verdict }
    })
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference))
}

export const KPI_GROUPS = {
  field: [KpiKey.travel_minutes, KpiKey.workload_spread],
  forecast: [
    KpiKey.wape_m1,
    KpiKey.wape_m2,
    KpiKey.bias_m1,
    KpiKey.bias_m2,
    KpiKey.mae_m1,
    KpiKey.mae_m2,
    KpiKey.interval_coverage,
  ],
  trust: [KpiKey.acceptance_rate, KpiKey.unexplained_overrides],
} as const

/** Close enough to a value that is best hit exactly: two points for shares such as bias and coverage. */
const NEAR = 0.02

export function goalMet({ better, goal }: KpiSeries, value: number): boolean | null {
  if (goal === undefined) return null
  // Compared as shown on screen, so "15%, goal 15%" is never marked as missed.
  value = Math.round(value * 100) / 100
  if (better === 'lower') return value <= goal
  if (better === 'higher') return value >= goal
  return Math.abs(value - goal) <= NEAR
}
