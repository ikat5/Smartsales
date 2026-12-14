import { useQuery } from '@tanstack/react-query'
import {
  getGetJobQueryKey,
  getListJobsQueryOptions,
  useCancelJob as useCancelJobMutation,
} from '@/shared/api/generated/backend/endpoints/jobs/jobs'
import { invalidatePaths, tq } from '@/shared/api/query'
import { queryClient } from '@/shared/api/query-client'
import { toJob } from '@/entities/job/adapt'
import { isJobActive } from '@/entities/job/job'

const noPersist = { query: { meta: { persist: false } } } as const

export const useActiveJobs = () =>
  useQuery({
    ...tq(getListJobsQueryOptions({ active: true, pageSize: 100 }, noPersist)),
    select: (page) => page.items.map(toJob),
    refetchInterval: ({ state }) => (state.data?.items.length ? 3000 : false),
  })

export const useJobs = () =>
  useQuery({
    ...tq(getListJobsQueryOptions({ pageSize: 100 }, noPersist)),
    select: (page) => page.items.map(toJob),
    refetchInterval: ({ state }) =>
      state.data?.items.some((j) => isJobActive(toJob(j).status)) ? 2000 : false,
  })

export const useCancelJob = () =>
  useCancelJobMutation({
    mutation: {
      onSuccess: (job) => {
        queryClient.setQueryData(tq({ queryKey: getGetJobQueryKey(job.id) }).queryKey, job)
        return invalidatePaths(queryClient, '/jobs')
      },
    },
  })
