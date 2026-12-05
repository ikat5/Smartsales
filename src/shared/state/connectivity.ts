import { create } from 'zustand'

interface Connectivity {
  /** False after a request failed before reaching the server. */
  reachable: boolean
  setReachable: (reachable: boolean) => void
}

export const useConnectivity = create<Connectivity>((set) => ({
  reachable: true,
  setReachable: (reachable) => set((s) => (s.reachable === reachable ? s : { reachable })),
}))
