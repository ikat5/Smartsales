import type { ForecastDetail, HolidayEffect, Horizon } from '@/shared/api/generated/model'

export interface FanRow {
  month: string
  p10?: number
  p50?: number
  p90?: number
  actual?: number
  approved?: number
  feasible?: number
  holidays: HolidayEffect[]
}

/**
 * One row per month. Past months show the forecasts made at the chosen distance, because mixing
 * one-month and two-month forecasts in one line would hide how much harder the second is.
 * Both future months are always shown.
 */
export function fanRows(
  { m1, m2, approvedTargets, feasibleProduction }: ForecastDetail,
  pastHorizon: Horizon,
): FanRow[] {
  const rows = new Map<string, FanRow>()
  const rowFor = (date: string) => {
    const month = date.slice(0, 7)
    let row = rows.get(month)
    if (!row) rows.set(month, (row = { month, holidays: [] }))
    return row
  }
  for (const forecast of [m1, m2]) {
    for (const { period, ...values } of forecast.points) {
      if (values.actual === undefined || forecast.horizon === pastHorizon)
        Object.assign(rowFor(period.start), values)
    }
    for (const holiday of forecast.holidayEffects)
      rowFor(holiday.period.start).holidays.push(holiday)
  }
  for (const m of approvedTargets) rowFor(m.period.start).approved = m.value
  for (const m of feasibleProduction) rowFor(m.period.start).feasible = m.value
  return [...rows.values()].sort((a, b) => a.month.localeCompare(b.month))
}
