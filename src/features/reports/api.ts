import { useQuery } from '@tanstack/react-query'
import {
  getGetFairnessQueryOptions,
  getGetKpisQueryOptions,
} from '@/shared/api/generated/endpoints/reports/reports'
import { getFairnessQueryOptions } from '@/shared/api/generated/backend/endpoints/plans/plans'
import type { FairnessDimension } from '@/shared/api/generated/model'
import { tq } from '@/shared/api/query'

export const useFairness = (planVersionId: string, dimension: FairnessDimension) =>
  useQuery(tq(getGetFairnessQueryOptions({ planVersionId, dimension })))

export const useKpis = () => useQuery(tq(getGetKpisQueryOptions()))

export const usePlanFairness = (planId: string) =>
  useQuery({ ...tq(getFairnessQueryOptions(planId)), enabled: planId !== '' })
