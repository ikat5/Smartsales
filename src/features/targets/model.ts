import { z } from 'zod'

export const targetsSearch = z.object({
  district: z.string().optional().catch(undefined),
  salesman: z.string().optional().catch(undefined),
  shop: z.string().optional().catch(undefined),
  product: z.coerce.number().int().positive().optional().catch(undefined),
  nonzero: z.boolean().optional().catch(undefined),
})
export type TargetsSearch = z.infer<typeof targetsSearch>

export const MIN_REASON = 10
