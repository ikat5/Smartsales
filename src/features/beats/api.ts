import { useQuery } from '@tanstack/react-query'
import {
  getGetBeatQueryOptions,
  getListBeatsQueryOptions,
  getListDeferredVisitsQueryOptions,
  getListWorkloadQueryOptions,
  useOptimizeBeats,
} from '@/shared/api/generated/endpoints/beats/beats'
import { tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'
import type { DeferredSearch } from './model'

export { useOptimizeBeats }

export const useBeats = (salesmanId: string | undefined, from: string, to: string) =>
  useQuery({
    ...tq(getListBeatsQueryOptions({ salesmanId: salesmanId ?? '', from, to })),
    enabled: salesmanId !== undefined,
  })

export const useBeat = (salesmanId: string, date: string) =>
  useQuery(tq(getGetBeatQueryOptions(salesmanId, date)))

export const useWorkload = (planVersionId: string) =>
  useQuery(tq(getListWorkloadQueryOptions({ planVersionId })))

export const useDeferredVisits = ({ reason, salesman }: DeferredSearch) =>
  usePagedRows((page) =>
    tq(
      getListDeferredVisitsQueryOptions({
        reason,
        salesmanId: salesman,
        page,
        pageSize: PAGE_SIZE,
      }),
    ),
  )
