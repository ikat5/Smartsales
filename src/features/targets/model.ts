import { z } from 'zod'
import {
  Confidence,
  OverrideReasonCode,
  ReviewStatus,
  TargetFlag,
  TargetLevel,
  TargetSort,
  type ReviewStatus as ReviewStatusType,
} from '@/shared/api/generated/model'
import type { Tone } from '@/shared/components/StatusPill'
import { parseWholeNumber } from '@/shared/lib/format'

export const targetsSearch = z.object({
  level: z.enum(TargetLevel).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  territory: z.string().optional().catch(undefined),
  salesman: z.string().optional().catch(undefined),
  confidence: z.enum(Confidence).optional().catch(undefined),
  flag: z.enum(TargetFlag).optional().catch(undefined),
  review: z.enum(ReviewStatus).optional().catch(undefined),
  sort: z.enum(TargetSort).optional().catch(undefined),
})
export type TargetsSearch = z.infer<typeof targetsSearch>

export const reconciliationSearch = z.object({
  infeasible: z.boolean().optional().catch(undefined),
})

export const REVIEW_TONE: Record<ReviewStatusType, Tone> = {
  pending: 'neutral',
  accepted: 'success',
  overridden: 'info',
}

export const MIN_REASON = 10
export const LARGE_CHANGE = 0.3

export const overrideForm = (current: number) =>
  z.object({
    value: z.string().transform((text, ctx) => {
      const value = parseWholeNumber(text)
      if (value === null) ctx.addIssue({ code: 'custom', message: 'valueError' })
      else if (value === current) ctx.addIssue({ code: 'custom', message: 'same' })
      return value ?? 0
    }),
    reasonCode: z.enum(OverrideReasonCode, 'codeError'),
    reason: z.string().trim().min(MIN_REASON, 'reasonError').max(500),
  })
