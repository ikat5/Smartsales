import {
  getListMyTenantsMockHandler,
  getLoginMockHandler,
  getLogoutMockHandler,
  getRefreshSessionMockHandler,
  getSelectTenantMockHandler,
} from '@/shared/api/generated/endpoints/auth/auth.msw'
import { tenantIdsOf, tenants, users } from '../fixtures/users'
import { guard, issueToken, network, problem, TOKEN_SECONDS } from '../lib/respond'

/** Stands in for the httpOnly refresh cookie, which a service worker cannot set. */
const COOKIE = 'smartsales.mock.refresh'
const remember = (userId: string, tenantId: string) =>
  sessionStorage.setItem(COOKIE, `${userId}:${tenantId}`)

export const authHandlers = [
  getLoginMockHandler(async ({ request }) => {
    await network()
    const { email, password } = await request.json()
    const user = users.find((u) => u.email === email.trim().toLowerCase())
    if (!user || password !== 'demo1234')
      throw problem(401, 'Sign-in failed', 'The email or password is not correct.')
    const mine = tenantIdsOf(user)
    const first = mine[0] ?? 'ten-demo'
    remember(user.id, first)
    return {
      accessToken: issueToken(user.id, first),
      expiresIn: TOKEN_SECONDS,
      tenants: tenants.filter((t) => mine.includes(t.id)),
    }
  }),
  getRefreshSessionMockHandler(async () => {
    await network()
    const [userId, tenantId] = (sessionStorage.getItem(COOKIE) ?? '').split(':')
    if (!userId || !tenantId) throw problem(401, 'Signed out', 'Sign in again.')
    return { accessToken: issueToken(userId, tenantId), expiresIn: TOKEN_SECONDS }
  }),
  getLogoutMockHandler(async () => {
    await network()
    sessionStorage.removeItem(COOKIE)
  }),
  getListMyTenantsMockHandler(
    guard(null, (_, user) => tenants.filter((t) => tenantIdsOf(user).includes(t.id))),
  ),
  getSelectTenantMockHandler(
    guard(null, async ({ request }, user) => {
      const { tenantId } = await request.json()
      if (!tenantIdsOf(user).includes(tenantId))
        throw problem(403, 'Forbidden', 'You do not belong to this company.')
      remember(user.id, tenantId)
      return { accessToken: issueToken(user.id, tenantId), expiresIn: TOKEN_SECONDS }
    }),
  ),
]
