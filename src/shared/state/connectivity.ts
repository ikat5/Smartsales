import { create } from 'zustand'

interface Connectivity {
  /** False after a request failed before reaching the server. */
  reachable: boolean
  /** When the oldest answer now coming from the service worker's cache was saved. */
  savedAt: string | null
  setReachable: (reachable: boolean) => void
  setServedFromCache: (savedAt: string) => void
}

export const useConnectivity = create<Connectivity>((set) => ({
  reachable: true,
  savedAt: null,
  setReachable: (reachable) =>
    set((s) =>
      s.reachable === reachable ? s : { reachable, savedAt: reachable ? null : s.savedAt },
    ),
  setServedFromCache: (savedAt) =>
    set((s) => ({
      reachable: false,
      savedAt: s.savedAt && s.savedAt < savedAt ? s.savedAt : savedAt,
    })),
}))
