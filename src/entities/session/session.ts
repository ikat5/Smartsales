import {
  queryOptions,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
  type QueryClient,
} from '@tanstack/react-query'
import { me as getMe, useUpdateMe } from '@/shared/api/generated/backend/endpoints/auth/auth'
import {
  getConfig,
  getGetConfigQueryKey,
} from '@/shared/api/generated/backend/endpoints/platform/platform'
import type { AppConfig as BackendConfig, UserOut } from '@/shared/api/generated/backend/model'
import type { AppConfig, DigitPref, Locale, Permission, User } from '@/shared/api/generated/model'
import { getAccessToken, NetworkError, refreshAccessToken } from '@/shared/api/http'
import { setQueryTenant, tq } from '@/shared/api/query'
import { hasStoredLanguage, setLanguage } from '@/shared/i18n'
import { can, ForbiddenError, isSalesmanOnly, type Scope } from '@/shared/lib/rbac'
import { usePrefs } from '@/shared/state/prefs'

/** The backend sends roles and permissions as plain strings; the screens use the same names. */
export const toUser = (u: UserOut): User => ({
  id: u.id,
  name: u.name,
  email: u.email,
  tenantId: u.tenantId,
  roles: u.roles as User['roles'],
  permissions: u.permissions as Permission[],
  territoryScope: u.territoryScope,
  locale: u.locale === 'bn' ? 'bn' : 'en',
  digitPref: u.digitPref === 'beng' ? 'beng' : 'latn',
})

// Uploads are not served by the backend (the screen is hidden), so their limits stay empty.
export type Config = AppConfig & { districts: string[] }

const toConfig = (c: BackendConfig): Config => ({
  businessDate: c.businessDate,
  currentPlanVersionId: c.currentPlanId ?? '',
  maxUploadBytes: 0,
  maxUploadRows: 0,
  datasets: [],
  districts: c.districts,
})

/** The one query without a tenant prefix: it is what tells us the tenant. */
export const meOptions = queryOptions({
  queryKey: ['me'],
  queryFn: async ({ signal }) => toUser(await getMe({ signal })),
  staleTime: 5 * 60_000,
})

/** Resolves the signed-in user, restoring the session from the refresh cookie after a page load. */
export async function ensureSession(client: QueryClient): Promise<User> {
  const cached = client.getQueryData(meOptions.queryKey)
  try {
    if (!getAccessToken()) await refreshAccessToken()
    const me = await client.ensureQueryData(meOptions)
    setQueryTenant(me.tenantId)
    return me
  } catch (error) {
    // Offline with a saved session: the persisted cache can still answer.
    if (error instanceof NetworkError && cached) {
      setQueryTenant(cached.tenantId)
      return cached
    }
    throw error
  }
}

export const useMe = (): User => useSuspenseQuery(meOptions).data

export function useCan() {
  const { data } = useQuery({ ...meOptions, enabled: false })
  return (permission: Permission, scope?: Scope) => can(data, permission, scope)
}

/** Route guard. Usage: beforeLoad: ({ context }) => requirePermission(context.user, 'audit.view') */
export function requirePermission(user: User, permission: Permission, scope?: Scope) {
  if (!can(user, permission, scope)) throw new ForbiddenError()
}

/** Guard for pages about the whole company. A salesman may see targets and territories, but only their own. */
export function requireOffice(user: User, permission: Permission) {
  requirePermission(user, permission)
  if (isSalesmanOnly(user)) throw new ForbiddenError()
}

const configOptions = () =>
  tq(
    queryOptions({
      queryKey: getGetConfigQueryKey(),
      queryFn: async ({ signal }) => toConfig(await getConfig({ signal })),
      staleTime: Infinity,
    }),
  )

export const ensureConfig = (client: QueryClient) => client.ensureQueryData(configOptions())

export const useConfig = () => useSuspenseQuery(configOptions()).data

/** A language chosen on this device wins; otherwise a first sign-in uses the one saved in the profile. */
export async function applyProfilePreferences(user: User) {
  if (hasStoredLanguage()) return
  usePrefs.getState().setDigits(user.digitPref)
  await setLanguage(user.locale)
}

/** Switches language and digits together, because most readers expect them to match. Digits can be changed after. */
export function useChangePreferences() {
  const client = useQueryClient()
  const save = useUpdateMe({
    mutation: {
      onSuccess: (me) => client.setQueryData(meOptions.queryKey, toUser(me)),
      meta: { errors: 'inline' },
    },
  })
  return {
    changeLanguage: (locale: Locale) => {
      const digitPref = locale === 'bn' ? 'beng' : 'latn'
      usePrefs.getState().setDigits(digitPref)
      void setLanguage(locale)
      if (getAccessToken()) save.mutate({ data: { locale, digitPref } })
    },
    changeDigits: (digitPref: DigitPref) => {
      usePrefs.getState().setDigits(digitPref)
      if (getAccessToken()) save.mutate({ data: { digitPref } })
    },
  }
}
