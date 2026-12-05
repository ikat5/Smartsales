import type { ProductionPlanRow } from '@/shared/api/generated/model'

export interface NetRequirementInput {
  demand: number
  desiredEndingInventory: number
  usableOpeningInventory: number
  confirmedReceipts: number
}

/** Before the floor at zero: negative means stock covers the month with some to spare. */
export const netBalance = (i: NetRequirementInput) =>
  i.demand + i.desiredEndingInventory - i.usableOpeningInventory - i.confirmedReceipts

export const netRequirement = (i: NetRequirementInput) => Math.max(0, netBalance(i))

export const inputOf = (row: ProductionPlanRow): NetRequirementInput => ({
  ...row,
  demand: row.demand.value,
})

/** Undefined when the factory has not reported what it can make. */
export const shortfall = (row: ProductionPlanRow): number | undefined =>
  row.feasibleProduction && Math.max(0, row.netRequirement - row.feasibleProduction.value)
