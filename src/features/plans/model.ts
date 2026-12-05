import { z } from 'zod'
import {
  PlanDiffKind,
  type ApprovalDecision,
  type ChecklistKey,
  type PlanStatus,
} from '@/shared/api/generated/model'
import type { Tone } from '@/shared/components/StatusPill'

export const compareSearch = z.object({
  kind: z.enum(PlanDiffKind).optional().catch(undefined),
})

export const PLAN_TONE: Record<PlanStatus, Tone> = {
  draft: 'neutral',
  pending_approval: 'warning',
  approved: 'info',
  published: 'success',
  superseded: 'neutral',
  rejected: 'danger',
}

export const DECISION_TONE: Record<ApprovalDecision, Tone> = {
  approved: 'success',
  rejected: 'danger',
  changes_requested: 'warning',
}

/** Where each point of the checklist can be looked at. */
export const CHECK_LINK = {
  low_confidence_reviewed: { to: '/targets', search: { confidence: 'low' } },
  overrides_explained: { to: '/targets', search: { flag: 'overridden' } },
  reconciliation_reviewed: { to: '/targets/reconciliation', search: { infeasible: true } },
  routes_feasible: { to: '/beats/workload', search: {} },
  production_reviewed: { to: '/forecast/production', search: { short: true } },
} as const satisfies Record<ChecklistKey, object>

export const MIN_COMMENT = 5
