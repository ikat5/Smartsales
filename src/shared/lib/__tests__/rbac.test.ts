import { describe, expect, it } from 'vitest'
import type { User } from '@/shared/api/generated/model'
import { can, isSalesmanOnly } from '../rbac'

const manager: Pick<User, 'permissions' | 'territoryScope'> = {
  permissions: ['territory.view', 'plan.approve'],
  territoryScope: 'all',
}
const salesman: Pick<User, 'permissions' | 'territoryScope'> = {
  permissions: ['territory.view'],
  territoryScope: ['ter-1'],
}

describe('can', () => {
  it('denies when signed out or without the permission', () => {
    expect(can(null, 'territory.view')).toBe(false)
    expect(can(salesman, 'plan.approve')).toBe(false)
  })
  it('limits a scoped user to their own territories', () => {
    expect(can(salesman, 'territory.view', { territoryId: 'ter-1' })).toBe(true)
    expect(can(salesman, 'territory.view', { territoryId: 'ter-2' })).toBe(false)
    expect(can(salesman, 'territory.view')).toBe(true)
  })
  it('lets scope "all" reach every territory, but never grants a missing permission', () => {
    expect(can(manager, 'territory.view', { territoryId: 'ter-2' })).toBe(true)
    expect(can(manager, 'settings.manage', { territoryId: 'ter-2' })).toBe(false)
  })
})

it('treats a person as salesman-only when no other role is present', () => {
  expect(isSalesmanOnly({ roles: ['salesman'] })).toBe(true)
  expect(isSalesmanOnly({ roles: ['salesman', 'manager'] })).toBe(false)
  expect(isSalesmanOnly({ roles: [] })).toBe(false)
})
