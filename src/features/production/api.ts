import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getGetProductionPlanQueryOptions,
  useUpdateProductionRow as useUpdateProductionRowMutation,
} from '@/shared/api/generated/endpoints/production/production'
import type { ScenarioKind } from '@/shared/api/generated/model'
import { invalidatePaths, tq } from '@/shared/api/query'

export const useProductionPlan = (planVersionId: string, scenario: ScenarioKind) =>
  useQuery({
    ...tq(getGetProductionPlanQueryOptions({ planVersionId, scenario })),
    placeholderData: keepPreviousData,
  })

export function useUpdateProductionRow() {
  const client = useQueryClient()
  return useUpdateProductionRowMutation({
    mutation: {
      onSuccess: () => invalidatePaths(client, '/production', '/forecasts', '/plans', '/audit'),
    },
  })
}
