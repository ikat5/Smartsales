import { expect, it } from 'vitest'
import type { Forecast, ForecastDetail, Horizon, Measured } from '@/shared/api/generated/model'
import { monthPeriod } from '@/shared/lib/dates'
import { fanRows } from '../lib/fan'

const forecast = (horizon: Horizon, past: number, month: string, future: number): Forecast => ({
  id: horizon,
  productId: 'p',
  horizon,
  modelVersion: 'v',
  metrics: { mae: 0, wape: 0, bias: 0, intervalCoverage: 0.8 },
  holidayEffects:
    horizon === 'M2'
      ? [
          {
            name: 'Eid',
            effectPct: 28,
            period: { start: '2027-02-09', end: '2027-02-12', grain: 'day' },
          },
        ]
      : [],
  points: [
    { period: monthPeriod('2026-11'), p10: past - 5, p50: past, p90: past + 5, actual: 100 },
    { period: monthPeriod(month), p10: future - 10, p50: future, p90: future + 10 },
  ],
})
const measure = (value: number, type: Measured['type'], month: string): Measured => ({
  value,
  type,
  unit: 'cartons',
  period: monthPeriod(month),
  source: { kind: 'manual', ref: 'x' },
})
const detail: ForecastDetail = {
  product: { id: 'p', sku: 'S', name: 'Soap', unit: 'cartons', packSize: 12, category: 'C' },
  m1: forecast('M1', 98, '2027-01', 110),
  m2: forecast('M2', 90, '2027-02', 130),
  approvedTargets: [measure(120, 'approved_target', '2027-01')],
  feasibleProduction: [measure(105, 'feasible_production', '2027-02')],
}

it('keeps one-month and two-month forecasts of the past apart but shows both future months', () => {
  const middles = (h: Horizon) => fanRows(detail, h).map((r) => [r.month, r.p50])
  expect(middles('M1')).toEqual([
    ['2026-11', 98],
    ['2027-01', 110],
    ['2027-02', 130],
  ])
  expect(middles('M2')).toEqual([
    ['2026-11', 90],
    ['2027-01', 110],
    ['2027-02', 130],
  ])
})

it('never merges forecast, target and production, and puts holidays in their month', () => {
  const [, january, february] = fanRows(detail, 'M1')
  expect(january).toMatchObject({ p50: 110, approved: 120, holidays: [] })
  expect(january?.feasible).toBeUndefined()
  expect(february).toMatchObject({
    p50: 130,
    feasible: 105,
    holidays: [{ name: 'Eid', effectPct: 28 }],
  })
  expect(february?.actual).toBeUndefined()
})
