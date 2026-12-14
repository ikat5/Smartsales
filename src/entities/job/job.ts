import { useQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import { getGetJobQueryOptions } from '@/shared/api/generated/backend/endpoints/jobs/jobs'
import type { Job, JobStatus } from '@/shared/api/generated/model'
import { tq } from '@/shared/api/query'
import { toJob } from './adapt'

export const isJobActive = (status: JobStatus) =>
  status === 'queued' || status === 'running' || status === 'cancelling'
export const isJobSuccess = (status: JobStatus) =>
  status === 'succeeded' || status === 'succeeded_with_fallback'

/** Polls quickly at first, then backs off: 1 s, 2 s, then every 5 s. */
export const pollDelay = (updates: number) => (updates <= 2 ? 1000 : updates <= 5 ? 2000 : 5000)

export function useJob(id: string | undefined) {
  return useQuery({
    ...tq(getGetJobQueryOptions(id ?? '')),
    select: toJob,
    enabled: id !== undefined,
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.data && !isJobActive(state.data.status as JobStatus)
        ? false
        : pollDelay(state.dataUpdateCount),
  })
}

interface JobTrayState {
  open: boolean
  ids: string[]
  setOpen: (open: boolean) => void
  /** Adds a started job to the tray and opens it. */
  track: (id: string) => void
  adopt: (jobs: Job[]) => void
  dismiss: (id: string) => void
  reset: () => void
}

export const useJobTray = create<JobTrayState>((set) => ({
  open: false,
  ids: [],
  setOpen: (open) => set({ open }),
  track: (id) => set((s) => ({ open: true, ids: [id, ...s.ids.filter((x) => x !== id)] })),
  adopt: (jobs) =>
    set((s) => {
      const fresh = jobs.map((j) => j.id).filter((id) => !s.ids.includes(id))
      return fresh.length > 0 ? { ids: [...s.ids, ...fresh] } : s
    }),
  dismiss: (id) => set((s) => ({ ids: s.ids.filter((x) => x !== id) })),
  reset: () => set({ open: false, ids: [] }),
}))
