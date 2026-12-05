import { z } from 'zod'

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined)

export const auditSearch = z.object({
  action: z.string().optional().catch(undefined),
  type: z.string().optional().catch(undefined),
  entity: z.string().optional().catch(undefined),
  actor: z.string().optional().catch(undefined),
  from: isoDate,
  to: isoDate,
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

export const ACTIONS = [
  'target.override',
  'target.accept',
  'targets.allocate',
  'territory.update',
  'territory.rebalance',
  'shops.reassign',
  'shop.set_location',
  'manual_queue.add',
  'beats.optimize',
  'forecast.run',
  'production.update',
  'plan.create',
  'plan.submit',
  'plan.approved',
  'plan.rejected',
  'plan.changes_requested',
  'plan.publish',
  'plan.restore',
  'upload.create',
  'upload.import',
  'export.create',
  'export.download',
  'job.cancel',
  'user.invite',
  'user.update',
  'product.update',
  'constraints.update',
  'holiday.create',
  'holiday.delete',
] as const
