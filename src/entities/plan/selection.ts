import { useSearch } from '@tanstack/react-router'
import { z } from 'zod'
import { useConfig } from '@/entities/session/session'
import { addMonths } from '@/shared/lib/dates'

/** Plan version and month live in the URL of every signed-in page, so a link shows the same numbers to everyone. */
export const selectionSearch = z.object({
  plan: z.string().optional().catch(undefined),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .catch(undefined),
})

export function usePlanMonths(): [string, string] {
  const current = useConfig().businessDate.slice(0, 7)
  return [addMonths(current, 1), addMonths(current, 2)]
}

export function useSelection() {
  const { plan, month } = useSearch({ from: '/_app' })
  const config = useConfig()
  const [m1] = usePlanMonths()
  return { planVersionId: plan ?? config.currentPlanVersionId, month: month ?? m1 }
}
