import { useQuery } from '@tanstack/react-query'
import {
  getBeatMetricsQueryOptions,
  getDeferredQueryOptions,
  getListBeatsQueryOptions,
  useOptimize as useOptimizeMutation,
} from '@/shared/api/generated/backend/endpoints/beats/beats'
import { useJobTray } from '@/entities/job/job'
import { getMyTodayQueryOptions } from '@/shared/api/generated/backend/endpoints/views/views'
import { tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'

export { useTerritoryWeek as useWeek } from '@/entities/territory/territory'

export const useBeatDay = (territory: string, date: string) =>
  useQuery({
    ...tq(getListBeatsQueryOptions({ territory, date })),
    select: (page) => page.items[0] ?? null,
  })

export const useBeatMetrics = () => useQuery(tq(getBeatMetricsQueryOptions()))

export const useDeferredRows = () =>
  usePagedRows((page) => tq(getDeferredQueryOptions({ page, pageSize: PAGE_SIZE })))

export function useOptimize() {
  const track = useJobTray((s) => s.track)
  return useOptimizeMutation({ mutation: { onSuccess: ({ jobId }) => track(jobId) } })
}

export const useMyToday = () => useQuery({ ...tq(getMyTodayQueryOptions()), retry: false })
