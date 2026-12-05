import { useQuery } from '@tanstack/react-query'
import {
  getGetJobQueryKey,
  getListJobsQueryOptions,
  useCancelJob as useCancelJobMutation,
} from '@/shared/api/generated/endpoints/jobs/jobs'
import { invalidatePaths, tq } from '@/shared/api/query'
import { queryClient } from '@/shared/api/query-client'
import { isJobActive } from '@/entities/job/job'

export const useActiveJobs = () =>
  useQuery({
    ...tq(getListJobsQueryOptions({ active: true }, { query: { meta: { persist: false } } })),
    refetchInterval: ({ state }) => (state.data?.length ? 3000 : false),
  })

export const useJobs = () =>
  useQuery({
    ...tq(getListJobsQueryOptions(undefined, { query: { meta: { persist: false } } })),
    refetchInterval: ({ state }) => (state.data?.some((j) => isJobActive(j.status)) ? 2000 : false),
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
