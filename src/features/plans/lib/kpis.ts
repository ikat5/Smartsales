import type { PlanVersionKpis } from '@/shared/api/generated/model'

export const KPI_KEYS = [
  'totalTargetUnits',
  'medianDayMinutes',
  'workloadSpread',
  'travelMinutesPerDay',
  'deferredVisits',
  'acceptanceRate',
] as const
export type KpiKey = (typeof KPI_KEYS)[number]

/** A higher target is neither good nor bad in itself, so it gets no verdict. */
const BETTER: Record<KpiKey, 'lower' | 'higher' | 'neutral'> = {
  totalTargetUnits: 'neutral',
  medianDayMinutes: 'lower',
  workloadSpread: 'lower',
  travelMinutesPerDay: 'lower',
  deferredVisits: 'lower',
  acceptanceRate: 'higher',
}

export interface KpiChange {
  key: KpiKey
  before: number
  after: number
  verdict: 'better' | 'worse' | null
}

export function compareKpis(before: PlanVersionKpis, after: PlanVersionKpis): KpiChange[] {
  return KPI_KEYS.flatMap((key) => {
    const a = before[key]
    const b = after[key]
    if (a === undefined || b === undefined) return []
    const verdict =
      a === b || BETTER[key] === 'neutral'
        ? null
        : b < a === (BETTER[key] === 'lower')
          ? 'better'
          : 'worse'
    return [{ key, before: a, after: b, verdict }]
  })
}
