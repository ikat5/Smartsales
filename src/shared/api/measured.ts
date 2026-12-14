import type { Measured as BackendMeasured } from './generated/backend/model'
import type { Measured, NumberType, Unit } from './generated/model'

const TYPES: Partial<Record<BackendMeasured['type'], NumberType>> = {
  historical_target: 'historical_target',
  actual_sales: 'actual_sales',
  forecast_demand: 'forecast',
  approved_target: 'approved_target',
  feasible_production: 'feasible_production',
}

// shortcut: only units seen in backend Measured so far; add more when a feature moves over.
const UNITS: Record<string, Unit> = {
  pieces: 'units',
  units: 'units',
  cartons: 'cartons',
  BDT: 'BDT',
  minutes: 'minutes',
  km: 'km',
  visits: 'visits',
}

/**
 * Backend number to the shape the shared components show. Throws on a type or unit the
 * screens cannot show yet, so a new backend value is noticed instead of being mislabelled.
 */
export function toMeasured(m: BackendMeasured): Measured {
  const type = TYPES[m.type]
  const unit = UNITS[m.unit]
  if (!type) throw new Error(`No frontend number type for backend type "${m.type}"`)
  if (!unit) throw new Error(`No frontend unit for backend unit "${m.unit}"`)
  return {
    value: m.value,
    unit,
    type,
    // A snapshot is one point in time; the frontend shows it as that day.
    period: { ...m.period, grain: m.period.grain === 'snapshot' ? 'day' : m.period.grain },
    source: { label: m.source.label, ref: m.source.ref },
    ...(m.range ? { range: m.range } : {}),
  }
}
