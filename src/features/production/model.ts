import { z } from 'zod'
import { ScenarioKind, type Product, type ProductionPlanRow } from '@/shared/api/generated/model'

export const productionSearch = z.object({
  scenario: z.enum(ScenarioKind).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  category: z.string().optional().catch(undefined),
  short: z.boolean().optional().catch(undefined),
})
export type ProductionSearch = z.infer<typeof productionSearch>

export interface ProductionItem {
  row: ProductionPlanRow
  product: Product
}
