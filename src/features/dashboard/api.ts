import { useQuery } from '@tanstack/react-query'
import { getGetOverviewQueryOptions } from '@/shared/api/generated/endpoints/reports/reports'
import { tq } from '@/shared/api/query'

export const useOverview = (selection: { planVersionId: string; month: string }) =>
  useQuery(tq(getGetOverviewQueryOptions(selection)))
