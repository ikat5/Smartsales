import { z } from 'zod'

export const auditSearch = z.object({
  type: z.string().optional().catch(undefined),
  entity: z.string().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
})
export type AuditSearch = z.infer<typeof auditSearch>
export const ENTITY_TYPES = [
  'plan',
  'target',
  'territory',
  'shop',
  'shops',
  'product',
  'upload',
  'job',
  'export',
  'user',
  'constraints',
  'holiday',
] as const
