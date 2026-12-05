import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { DigitPref } from '@/shared/api/generated/model'

interface Prefs {
  digits: DigitPref
  theme: 'light' | 'dark'
  sidebarCollapsed: boolean
  setDigits: (digits: DigitPref) => void
  setTheme: (theme: 'light' | 'dark') => void
  toggleSidebar: () => void
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      digits: 'latn',
      theme: 'light',
      sidebarCollapsed: false,
      setDigits: (digits) => set({ digits }),
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    { name: 'smartsales.prefs' },
  ),
)
