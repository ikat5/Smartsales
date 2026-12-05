import type { NumberType } from '@/shared/api/generated/model'

/** CSS variable for marks (dots, bars, lines). Text next to a mark stays in the normal text colour. */
export const NUMBER_TYPE_VAR: Record<NumberType, string> = {
  historical_target: '--nt-historical',
  actual_sales: '--nt-actual',
  forecast: '--nt-forecast',
  approved_target: '--nt-approved',
  feasible_production: '--nt-feasible',
}
export const numberTypeColor = (type: NumberType) => `var(${NUMBER_TYPE_VAR[type]})`
