import { z } from 'zod'
import {
  LocationStatus,
  ShopImportance,
  ShopStatus,
  ShopType,
  type BalanceMetric,
} from '@/shared/api/generated/model'

export const territoriesSearch = z.object({
  territory: z.string().optional().catch(undefined),
  shop: z.string().optional().catch(undefined),
  type: z.enum(ShopType).optional().catch(undefined),
  status: z.enum(ShopStatus).optional().catch(undefined),
})
export type TerritoriesSearch = z.infer<typeof territoriesSearch>

export const territoryShopsSearch = z.object({
  q: z.string().optional().catch(undefined),
  importance: z.enum(ShopImportance).optional().catch(undefined),
  location: z.enum(LocationStatus).optional().catch(undefined),
})
export type TerritoryShopsSearch = z.infer<typeof territoryShopsSearch>

export function verdict({ current, proposed, better }: BalanceMetric): 'better' | 'worse' | 'same' {
  // Half a point is below what the travel-time estimate can tell apart.
  if (Math.abs(proposed - current) < 0.005) return 'same'
  return proposed < current === (better === 'lower') ? 'better' : 'worse'
}
