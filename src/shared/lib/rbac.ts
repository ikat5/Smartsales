import type { Permission, User } from '@/shared/api/generated/model'

export interface Scope {
  territoryId?: string
}

/** Cosmetic check only. The API enforces the same rules on every request. */
export function can(
  user: Pick<User, 'permissions' | 'territoryScope'> | null | undefined,
  permission: Permission,
  scope?: Scope,
): boolean {
  if (!user?.permissions.includes(permission)) return false
  if (scope?.territoryId === undefined || user.territoryScope === 'all') return true
  return user.territoryScope.includes(scope.territoryId)
}

/** A person who is only a salesman gets the reduced navigation and lands on Today. */
export function isSalesmanOnly(user: Pick<User, 'roles'>): boolean {
  return user.roles.length > 0 && user.roles.every((r) => r === 'salesman')
}

export class ForbiddenError extends Error {
  constructor() {
    super('Forbidden')
    this.name = 'ForbiddenError'
  }
}
