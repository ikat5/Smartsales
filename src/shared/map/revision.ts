import { create } from 'zustand'

/** Goes up when shops move between territories, so tiles already on screen are fetched again. */
export const useTileRevision = create<{ revision: number; bump: () => void }>((set) => ({
  revision: 0,
  bump: () => set((s) => ({ revision: s.revision + 1 })),
}))
