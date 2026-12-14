import { expect, it } from 'vitest'
import type { Measured as BackendMeasured } from '../generated/backend/model'
import { toMeasured } from '../measured'

const base: BackendMeasured = {
  value: 1200,
  unit: 'pieces',
  type: 'forecast_demand',
  period: { start: '2027-01-01', end: '2027-01-31', grain: 'month' },
  source: { label: 'SYNTHETIC', ref: 'synthetic panel v1' },
  range: { p10: 900, p50: 1200, p90: 1500 },
}

it('maps type, unit and keeps the source label and range', () => {
  expect(toMeasured(base)).toEqual({
    value: 1200,
    unit: 'units',
    type: 'forecast',
    period: base.period,
    source: { label: 'SYNTHETIC', ref: 'synthetic panel v1' },
    range: base.range,
  })
})

it('shows a snapshot as a day and drops an empty range', () => {
  const m = toMeasured({
    ...base,
    period: { start: '2027-01-05', end: '2027-01-05', grain: 'snapshot' },
    range: null,
  })
  expect(m.period.grain).toBe('day')
  expect(m).not.toHaveProperty('range')
})

it('throws on a type or unit the screens cannot show', () => {
  expect(() => toMeasured({ ...base, type: 'metric' })).toThrow(/metric/)
  expect(() => toMeasured({ ...base, unit: 'BDT per carton' })).toThrow(/BDT per carton/)
})
