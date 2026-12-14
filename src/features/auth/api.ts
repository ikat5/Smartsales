import { useMutation, useQueryClient } from '@tanstack/react-query'
import { login } from '@/shared/api/generated/backend/endpoints/auth/auth'
import {
  getListMyTenantsQueryOptions,
  selectTenant,
} from '@/shared/api/generated/endpoints/auth/auth'
import type { LoginRequest, User } from '@/shared/api/generated/model'
import { setAccessToken } from '@/shared/api/http'
import { clearCache } from '@/shared/api/query-client'
import { applyProfilePreferences, ensureSession } from '@/entities/session/session'

export const myTenantsOptions = () =>
  getListMyTenantsQueryOptions({ query: { meta: { persist: false } } })

/** Resolves to null when the person still has to choose a company (the backend gives one per user today). */
export function useSignIn() {
  const client = useQueryClient()
  return useMutation({
    meta: { errors: 'inline' },
    mutationFn: async (credentials: LoginRequest): Promise<User | null> => {
      const result = await login(credentials)
      await clearCache()
      setAccessToken(result.accessToken)
      if (result.tenants.length > 1) return null
      const me = await ensureSession(client)
      await applyProfilePreferences(me)
      return me
    },
  })
}

export function useSelectTenant() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (tenantId: string): Promise<User> => {
      const { accessToken } = await selectTenant({ tenantId })
      await clearCache()
      setAccessToken(accessToken)
      const me = await ensureSession(client)
      await applyProfilePreferences(me)
      return me
    },
  })
}
