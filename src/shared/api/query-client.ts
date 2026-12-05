import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { MutationCache, QueryClient } from '@tanstack/react-query'
import {
  persistQueryClientRestore,
  persistQueryClientSubscribe,
} from '@tanstack/react-query-persist-client'
import i18n from 'i18next'
import { del, get, set } from 'idb-keyval'
import { toast } from 'sonner'
import { ApiError, NetworkError } from './http'
import { useConflict } from '@/shared/state/conflict'

const DAY = 24 * 60 * 60_000

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: { persist?: false }
    /** inline: the form shows the error itself, so no toast. */
    mutationMeta: { errors?: 'inline' }
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: DAY,
      // The service worker and the saved cache can answer while the browser reports offline.
      networkMode: 'offlineFirst',
      retry: (count, error) =>
        count < 2 &&
        !(error instanceof NetworkError) &&
        !(error instanceof ApiError && error.status < 500),
    },
    mutations: { networkMode: 'always' },
  },
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (error instanceof ApiError && error.status === 409) {
        useConflict.getState().show(error.message)
        return
      }
      if (mutation.meta?.errors === 'inline') return
      toast.error(i18n.t('error.actionFailed'), {
        description: error instanceof NetworkError ? i18n.t('error.network') : error.message,
      })
    },
  }),
})

const persister = createAsyncStoragePersister({
  key: 'smartsales.cache',
  storage: {
    getItem: (key) => get<string>(key).then((v) => v ?? null),
    setItem: (key, value: string) => set(key, value),
    removeItem: (key) => del(key),
  },
  throttleTime: 2000,
})

const persistence = { queryClient, persister, maxAge: DAY, buster: __APP_VERSION__ }

export async function restoreCache() {
  await persistQueryClientRestore(persistence)
  persistQueryClientSubscribe({
    ...persistence,
    dehydrateOptions: {
      shouldDehydrateQuery: (q) => q.state.status === 'success' && q.meta?.persist !== false,
    },
  })
}

/** On sign-out or company switch nothing from the previous session may stay on the device. */
export async function clearCache() {
  queryClient.clear()
  await persister.removeClient()
  // Name set in vite.config.ts. Not available on plain http, where there is no service worker either.
  if ('caches' in globalThis) await caches.delete('api')
}
