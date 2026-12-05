import { create } from 'zustand'

/** Set when any mutation returns 409; the app shell shows one shared dialog for it. */
export const useConflict = create<{
  detail: string | null
  show: (d: string) => void
  clear: () => void
}>((set) => ({
  detail: null,
  show: (detail) => set({ detail }),
  clear: () => set({ detail: null }),
}))
