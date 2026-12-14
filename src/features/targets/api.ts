import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getGetTargetQueryOptions,
  getListTargetsQueryOptions,
  getSalesmanTargetsQueryOptions,
  useOverrideTarget as useOverrideTargetMutation,
} from '@/shared/api/generated/backend/endpoints/plans/plans'
import { invalidatePaths, tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'
import type { TargetsSearch } from './model'

export const useTargets = (planId: string, s: TargetsSearch) =>
  usePagedRows((page) =>
    tq(
      getListTargetsQueryOptions(planId, {
        district: s.district,
        salesman: s.salesman,
        shop: s.shop,
        product: s.product,
        nonzero: s.nonzero,
        page,
        pageSize: PAGE_SIZE,
      }),
    ),
  )

export const useSalesmanTargets = (planId: string, district: string | undefined) =>
  usePagedRows((page) =>
    tq(getSalesmanTargetsQueryOptions(planId, { district, page, pageSize: PAGE_SIZE })),
  )

/** Reading the target stores its ETag; the override sends it back as If-Match (see http.ts). */
export const useTarget = (planId: string, id: string) =>
  useQuery({ ...tq(getGetTargetQueryOptions(planId, id)), staleTime: 0 })

export function useOverrideTarget() {
  const client = useQueryClient()
  return useOverrideTargetMutation({
    mutation: {
      meta: { errors: 'inline' },
      onSuccess: () => invalidatePaths(client, '/plans', '/audit', '/reports'),
    },
  })
}
