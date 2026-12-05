import { faker } from '@faker-js/faker'
import { delay, HttpResponse } from 'msw'
import type { Permission, Problem, User } from '@/shared/api/generated/model'
import { can } from '@/shared/lib/rbac'
import { users } from '../fixtures/users'
import { scenarioIs } from '../scenarios'

export function problem(status: number, title: string, detail: string, errors?: Problem['errors']) {
  return HttpResponse.json(
    {
      type: 'about:blank',
      status,
      title,
      detail,
      traceId: faker.string.hexadecimal({ length: 16, prefix: '' }),
      ...(errors && { errors }),
    },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )
}

export const notFound = (what: string) => problem(404, 'Not found', `${what} does not exist.`)
export const forbidden = () => problem(403, 'Forbidden', 'This is outside your access.')
export const conflict = (detail: string) => problem(409, 'Changed by someone else', detail)

const TOKEN_MS = 15 * 60 * 1000
export const TOKEN_SECONDS = TOKEN_MS / 1000
export const issueToken = (userId: string, tenantId: string) =>
  `mock.${userId}.${tenantId}.${Date.now() + TOKEN_MS}`

export function userFrom(request: Request): User | null {
  const [kind, userId, tenantId, expires] = (request.headers.get('Authorization') ?? '')
    .replace('Bearer ', '')
    .split('.')
  if (kind !== 'mock' || !tenantId || Number(expires) < Date.now()) return null
  const user = users.find((u) => u.id === userId)
  return user ? { ...user, tenantId } : null
}

export async function network() {
  if (scenarioIs('offline')) throw HttpResponse.error()
  if (scenarioIs('slow_network')) await delay(2500)
}

/** Simulates the network, then authenticates and authorises before the resolver runs. */
export function guard<I extends { request: Request }, T>(
  permission: Permission | null,
  resolver: (info: I, user: User) => T | Promise<T>,
): (info: I) => Promise<T> {
  return async (info) => {
    await network()
    const user = userFrom(info.request)
    if (!user) throw problem(401, 'Signed out', 'The access token is missing or expired.')
    if (permission && !can(user, permission)) throw forbidden()
    return resolver(info, user)
  }
}

export const inScope = (user: User, territoryId: string | undefined) =>
  user.territoryScope === 'all' ||
  (territoryId !== undefined && user.territoryScope.includes(territoryId))

export const queryOf = (request: Request) => new URL(request.url).searchParams

export function paginate<T>(request: Request, items: readonly T[]) {
  const q = queryOf(request)
  const page = Math.max(1, Number(q.get('page') ?? 1))
  const pageSize = Math.min(200, Math.max(1, Number(q.get('pageSize') ?? 50)))
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    pageSize,
  }
}

const versions = new Map<string, number>()
const etagOf = (path: string) => `"v${versions.get(path) ?? 1}"`

/** Returns the body with an ETag header, which the generated handlers do not send. */
export function withEtag(path: string, body: object): never {
  throw HttpResponse.json(body, { headers: { ETag: etagOf(path) } })
}

export function bumpEtag(path: string, request: Request) {
  const sent = request.headers.get('If-Match')
  if (sent && sent !== etagOf(path)) throw conflict('The record changed after you opened it.')
  versions.set(path, (versions.get(path) ?? 1) + 1)
}

let conflictPending = true
/** plan_conflict_409: the first guarded change fails, the retry works. */
export function simulateConflict() {
  if (scenarioIs('plan_conflict_409') && conflictPending) {
    conflictPending = false
    throw conflict('Nusrat Jahan changed this a moment ago.')
  }
}
