import { expect, it } from 'vitest'
import type { ForecastOut } from '@/shared/api/generated/backend/model'
import { byMonth } from '../model'

const row = (district: string, month: string, horizon: number, value: number): ForecastOut => ({
  product: { id: 'p', skuNo: 1, name: 'P' },
  district,
  districtId: district,
  month,
  horizon,
  scenario: 'normal',
  modelVersion: 'v',
  demand: {
    value,
    unit: 'pieces',
    type: 'forecast_demand',
    period: { start: month, end: month, grain: 'month' },
    source: { label: 'SYNTHETIC', ref: 'v' },
    range: { p10: value - 1, p50: value, p90: value + 1 },
  },
})

it('adds districts per month and drops the quantiles, which do not add up', () => {
  const rows = [
    row('A', '2027-01-01', 1, 10),
    row('B', '2027-01-01', 1, 5),
    row('A', '2027-02-01', 2, 7),
  ]
  expect(byMonth(rows)).toEqual([
    { month: '2027-01-01', p50: 15 },
    { month: '2027-02-01', p50: 7 },
  ])
})

it('keeps the nearest horizon when a month has two, and the range for one district', () => {
  const rows = [row('A', '2027-01-01', 2, 99), row('A', '2027-01-01', 1, 10)]
  expect(byMonth(rows)).toEqual([{ month: '2027-01-01', p50: 10, p10: 9, p90: 11 }])
})
