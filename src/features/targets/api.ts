import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getGetReconciliationQueryOptions,
  getGetTargetQueryOptions,
  getListTargetsQueryOptions,
  useAcceptTarget as useAcceptTargetMutation,
  useAllocateTargets,
  useOverrideTarget as useOverrideTargetMutation,
} from '@/shared/api/generated/endpoints/targets/targets'
import type { Target } from '@/shared/api/generated/model'
import { invalidatePaths, tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'
import type { TargetsSearch } from './model'

export { useAllocateTargets }

interface Selection {
  planVersionId: string
  month: string
}

export const useTargets = ({ planVersionId, month }: Selection, s: TargetsSearch) =>
  usePagedRows((page) =>
    tq(
      getListTargetsQueryOptions({
        planVersionId,
        month,
        level: s.level ?? 'shop',
        q: s.q,
        territoryId: s.territory,
        salesmanId: s.salesman,
        confidence: s.confidence,
        flag: s.flag,
        reviewStatus: s.review,
        sort: s.sort,
        page,
        pageSize: PAGE_SIZE,
      }),
    ),
  )

export const useTarget = (id: string) => useQuery(tq(getGetTargetQueryOptions(id)))

export const useReconciliation = (selection: Selection) =>
  useQuery(tq(getGetReconciliationQueryOptions(selection)))

/** The version the person was looking at, so a change made by someone else in between is not overwritten. */
export const ifMatch = (target: Target) => ({ 'If-Match': `"${target.version}"` })

const AFFECTED = ['/targets', '/plans', '/audit', '/reports', '/me/today']

export function useOverrideTarget() {
  const client = useQueryClient()
  return useOverrideTargetMutation({
    mutation: { onSuccess: () => invalidatePaths(client, ...AFFECTED) },
  })
}

export function useAcceptTarget() {
  const client = useQueryClient()
  return useAcceptTargetMutation({
    mutation: { onSuccess: () => invalidatePaths(client, ...AFFECTED) },
  })
}
