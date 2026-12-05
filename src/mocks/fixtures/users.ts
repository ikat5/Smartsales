import type { Permission, Role, RoleDefinition, Tenant, User } from '@/shared/api/generated/model'

const ALL: Permission[] = [
  'data.upload',
  'data.view',
  'territory.view',
  'territory.edit',
  'beat.optimize',
  'target.view',
  'target.override',
  'forecast.view',
  'production.edit',
  'plan.approve',
  'plan.publish',
  'plan.restore',
  'audit.view',
  'export.create',
  'settings.manage',
  'job.cancel',
]

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => p !== 'settings.manage'),
  planner: [
    'data.upload',
    'data.view',
    'territory.view',
    'territory.edit',
    'beat.optimize',
    'target.view',
    'target.override',
    'forecast.view',
    'production.edit',
    'export.create',
    'job.cancel',
  ],
  salesman: ['territory.view', 'target.view'],
  admin: [
    'data.upload',
    'data.view',
    'territory.view',
    'audit.view',
    'settings.manage',
    'job.cancel',
  ],
  auditor: ['data.view', 'territory.view', 'target.view', 'forecast.view', 'audit.view'],
}

export const roles: RoleDefinition[] = (Object.keys(ROLE_PERMISSIONS) as Role[]).map((role) => ({
  role,
  permissions: ROLE_PERMISSIONS[role],
}))

export const permissionsFor = (r: Role[]) => [
  ...new Set(r.flatMap((role) => ROLE_PERMISSIONS[role])),
]

export const tenants: Tenant[] = [
  { id: 'ten-demo', name: 'Demo Distributors Ltd', plan: 'growth', locale: 'en' },
  { id: 'ten-padma', name: 'Padma Foods Ltd', plan: 'starter', locale: 'bn' },
]

const user = (
  id: string,
  name: string,
  role: Role,
  territoryScope: User['territoryScope'],
): User => ({
  id,
  name,
  email: `${role}@demo.bd`,
  tenantId: 'ten-demo',
  roles: [role],
  permissions: permissionsFor([role]),
  territoryScope,
  locale: 'en',
  digitPref: 'latn',
})

export const users: User[] = [
  user('usr-owner', 'Farida Yasmin', 'owner', 'all'),
  user('usr-manager', 'Tanvir Ahmed', 'manager', 'all'),
  user('usr-planner', 'Nusrat Jahan', 'planner', 'all'),
  user('usr-salesman', 'Rubel Hossain', 'salesman', ['ter-13']),
  user('usr-admin', 'Imran Kabir', 'admin', 'all'),
  user('usr-auditor', 'Shirin Akter', 'auditor', 'all'),
]

export const tenantIdsOf = (u: User) =>
  u.id === 'usr-owner' ? ['ten-demo', 'ten-padma'] : ['ten-demo']
/** The demo salesman account works as this salesman. */
export const SALESMAN_OF_USER: Record<string, string> = { 'usr-salesman': 'sm-13' }
