import type { Permission } from '@/shared/api/generated/model'

export type PlanStep = 'submit' | 'approve' | 'reject' | 'publish' | 'restore'

/** Which steps a plan in this status allows, and the permission each needs (as the backend). */
export const STEPS: Record<string, readonly PlanStep[]> = {
  draft: ['submit'],
  pending_approval: ['approve', 'reject'],
  approved: ['publish'],
}

export const STEP_PERMISSION: Record<PlanStep, Permission> = {
  submit: 'target.override',
  approve: 'plan.approve',
  reject: 'plan.approve',
  publish: 'plan.publish',
  restore: 'plan.restore',
}

export const MIN_REASON = 5
