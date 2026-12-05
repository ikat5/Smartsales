import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getComparePlansQueryOptions,
  getGetPlanChecklistQueryOptions,
  getGetPlanQueryOptions,
  getListApprovalsQueryOptions,
  useCreatePlan as useCreatePlanMutation,
  useDecidePlan as useDecidePlanMutation,
  usePublishPlan as usePublishPlanMutation,
  useRestorePlan as useRestorePlanMutation,
  useSubmitPlan as useSubmitPlanMutation,
} from '@/shared/api/generated/endpoints/plans/plans'
import type { PlanVersion } from '@/shared/api/generated/model'
import { invalidatePaths, tq } from '@/shared/api/query'

export const usePlan = (id: string) => useQuery(tq(getGetPlanQueryOptions(id)))
export const useChecklist = (id: string) => useQuery(tq(getGetPlanChecklistQueryOptions(id)))
export const useApprovals = (id: string) => useQuery(tq(getListApprovalsQueryOptions(id)))
export const usePlanDiff = (id: string, otherId: string) =>
  useQuery(tq(getComparePlansQueryOptions(id, otherId)))

/** The version the person was looking at, so nobody approves or publishes something they have not seen. */
export const ifMatch = (plan: PlanVersion) => ({ 'If-Match': plan.etag })

function useRefresh() {
  const client = useQueryClient()
  return { mutation: { onSuccess: () => invalidatePaths(client, '/plans', '/audit', '/config') } }
}

export const useCreatePlan = () => useCreatePlanMutation(useRefresh())
export const useSubmitPlan = () => useSubmitPlanMutation(useRefresh())
export const useDecidePlan = () => useDecidePlanMutation(useRefresh())
export const usePublishPlan = () => usePublishPlanMutation(useRefresh())
export const useRestorePlan = () => useRestorePlanMutation(useRefresh())
