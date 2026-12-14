import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getComparePlansQueryOptions,
  getGetPlanQueryOptions,
  getPlanApprovalsQueryOptions,
  getPlanChecklistQueryOptions,
  getPlanKpisQueryOptions,
  useAllocate as useAllocateMutation,
  useApprovePlan,
  useCreatePlan as useCreatePlanMutation,
  usePublishPlan,
  useRejectPlan,
  useRestorePlan,
  useSubmitPlan,
} from '@/shared/api/generated/backend/endpoints/plans/plans'
import { invalidatePaths, tq } from '@/shared/api/query'
import { useJobTray } from '@/entities/job/job'

export const usePlan = (id: string) => useQuery(tq(getGetPlanQueryOptions(id)))
export const usePlanKpis = (id: string, enabled = true) =>
  useQuery({ ...tq(getPlanKpisQueryOptions(id)), enabled })
export const useChecklist = (id: string) => useQuery(tq(getPlanChecklistQueryOptions(id)))
export const useApprovals = (id: string) => useQuery(tq(getPlanApprovalsQueryOptions(id)))
export const useComparison = (id: string, other: string) =>
  useQuery(tq(getComparePlansQueryOptions(id, { other })))

function useRefresh() {
  const client = useQueryClient()
  return {
    mutation: {
      onSuccess: () => invalidatePaths(client, '/plans', '/audit', '/config', '/reports'),
    },
  }
}

/** Each step needs a reason; the backend writes it to the audit log. */
export function usePlanSteps() {
  const refresh = useRefresh()
  return {
    submit: useSubmitPlan(refresh),
    approve: useApprovePlan(refresh),
    reject: useRejectPlan(refresh),
    publish: usePublishPlan(refresh),
    restore: useRestorePlan(refresh),
  }
}

export const useCreatePlan = () => useCreatePlanMutation(useRefresh())

export function useAllocate() {
  const track = useJobTray((s) => s.track)
  return useAllocateMutation({ mutation: { onSuccess: ({ jobId }) => track(jobId) } })
}
