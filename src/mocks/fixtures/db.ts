import { faker } from '@faker-js/faker'
import type {
  Approval,
  AuditLogEntry,
  ExportRecord,
  ManualQueueItem,
  PlanVersion,
  Ref,
  Upload,
  User,
} from '@/shared/api/generated/model'
import { addDays } from '@/shared/lib/dates'
import { businessDate } from './calendar'
import { users } from './users'

/** Session state. A page reload starts again from the seed. */
let sequence = 1000
export const nextId = (prefix: string) => `${prefix}-${++sequence}`
export const nowIso = () => `${businessDate()}T${new Date().toISOString().slice(11)}`

const ref = (id: string): Ref => {
  const u = users.find((x) => x.id === id)
  return { id, name: u?.name ?? id }
}

const kpis = (
  units: number,
  median: number,
  spread: number,
  travel: number,
  deferred: number,
  acceptance: number,
) => ({
  totalTargetUnits: units,
  medianDayMinutes: median,
  workloadSpread: spread,
  travelMinutesPerDay: travel,
  deferredVisits: deferred,
  acceptanceRate: acceptance,
})

const plan = (
  number: number,
  name: string,
  status: PlanVersion['status'],
  validFrom: string,
  createdBy: string,
  createdAt: string,
  values: PlanVersion['kpis'],
  extra: Partial<PlanVersion> = {},
): PlanVersion => ({
  id: `plan-${number}`,
  number,
  name,
  status,
  validFrom,
  createdBy: ref(createdBy),
  createdAt,
  kpis: values,
  etag: `"plan-${number}-1"`,
  ...extra,
})

export const db = {
  plans: [
    plan(
      14,
      'January plan, fewer long days',
      'draft',
      '2027-01-01',
      'usr-planner',
      '2026-12-05T11:20:00+06:00',
      kpis(5_262_000, 421, 0.17, 131, 1204, 0.48),
      { basedOnVersionId: 'plan-13' },
    ),
    plan(
      13,
      'January plan',
      'pending_approval',
      '2027-01-01',
      'usr-planner',
      '2026-12-04T16:05:00+06:00',
      kpis(5_218_000, 434, 0.21, 138, 1246, 0.52),
      { basedOnVersionId: 'plan-12' },
    ),
    plan(
      12,
      'December plan',
      'published',
      '2026-12-01',
      'usr-planner',
      '2026-11-25T10:30:00+06:00',
      kpis(5_034_000, 447, 0.27, 149, 1391, 0.81),
      { basedOnVersionId: 'plan-11' },
    ),
    plan(
      11,
      'November plan',
      'superseded',
      '2026-11-01',
      'usr-planner',
      '2026-10-24T12:00:00+06:00',
      kpis(4_921_000, 452, 0.29, 152, 1466, 0.78),
      { validTo: '2026-11-30', basedOnVersionId: 'plan-10' },
    ),
    plan(
      10,
      'November plan, higher growth',
      'rejected',
      '2026-11-01',
      'usr-planner',
      '2026-10-22T15:45:00+06:00',
      kpis(5_630_000, 498, 0.34, 163, 1980, 0.31),
    ),
    plan(
      9,
      'October plan',
      'superseded',
      '2026-10-01',
      'usr-manager',
      '2026-09-26T09:15:00+06:00',
      kpis(4_876_000, 458, 0.31, 155, 1502, 0.74),
      { validTo: '2026-10-31' },
    ),
  ],
  approvals: [
    {
      id: 'apr-1',
      planVersionId: 'plan-12',
      decision: 'approved',
      actor: ref('usr-manager'),
      comment: 'Checked the overloaded Dhaka routes with the area team.',
      checklist: [
        { key: 'low_confidence_reviewed', ok: true },
        { key: 'routes_feasible', ok: true },
      ],
      at: '2026-11-27T17:40:00+06:00',
    },
    {
      id: 'apr-2',
      planVersionId: 'plan-10',
      decision: 'rejected',
      actor: ref('usr-manager'),
      comment: 'Growth is above what the factory can supply in November.',
      checklist: [{ key: 'production_reviewed', ok: false }],
      at: '2026-10-23T11:05:00+06:00',
    },
  ] as Approval[],
  audit: [] as AuditLogEntry[],
  uploads: [
    {
      id: 'upl-3',
      dataset: 'sales',
      fileName: 'sales_nov.csv',
      sizeBytes: 18_400_000,
      rows: 412_300,
      status: 'imported',
      issues: [],
    },
    {
      id: 'upl-2',
      dataset: 'inventory',
      fileName: 'stock_30nov.xlsx',
      sizeBytes: 214_000,
      rows: 400,
      status: 'imported',
      issues: [],
    },
    {
      id: 'upl-1',
      dataset: 'shops',
      fileName: 'shop_master.csv',
      sizeBytes: 61_200_000,
      rows: 719_817,
      status: 'imported',
      issues: [
        {
          row: 1204,
          column: 'lat',
          code: 'out_of_range',
          message: 'Latitude 92.1 is outside Bangladesh',
        },
      ],
    },
  ] as Upload[],
  exports: [] as ExportRecord[],
  manualQueue: [] as ManualQueueItem[],
  constraints: {
    shiftMinutes: 480,
    maxVisitsPerDay: 32,
    visitMinutesA: 13,
    visitMinutesB: 10,
    visitMinutesC: 8,
    maxTargetChangePct: 20,
    minSimilarShops: 8,
  },
  versions: new Map<string, number>(),
}

const SEED_ACTIONS = [
  ['target.override', 'target', 'Shop was closed for repairs last month'],
  ['target.accept', 'target', undefined],
  ['territory.update', 'territory', 'Salesman on leave until mid month'],
  ['shops.reassign', 'territory', 'Moved across the river to cut travel time'],
  ['upload.import', 'upload', undefined],
  ['beats.optimize', 'job', undefined],
] as const

faker.seed(42)
for (let i = 0; i < 260; i++) {
  const [action, type, reason] = SEED_ACTIONS[i % SEED_ACTIONS.length] ?? SEED_ACTIONS[0]
  const actor = users[1 + (i % 2)] ?? users[0]
  if (!actor) break
  const before = faker.number.int({ min: 40, max: 220 })
  db.audit.push({
    id: `aud-${260 - i}`,
    at: `${addDays('2026-12-05', -Math.floor(i / 9))}T${String(17 - (i % 9)).padStart(2, '0')}:${String(faker.number.int({ min: 10, max: 59 }))}:00+06:00`,
    actor: { id: actor.id, name: actor.name, role: actor.roles[0] ?? 'planner' },
    action,
    entity: {
      type,
      id:
        type === 'target'
          ? `tgt-shop-${faker.number.int({ min: 1, max: 5000 })}-202612`
          : type === 'territory'
            ? `ter-${faker.number.int({ min: 1, max: 60 })}`
            : `${type.slice(0, 3)}-${faker.number.int({ min: 1, max: type === 'upload' ? 3 : 99 })}`,
    },
    ...(reason && { reason }),
    ...(action === 'target.override' && {
      before: { value: before },
      after: { value: before + faker.number.int({ min: -25, max: 30 }) },
    }),
    ...(action === 'territory.update' && { before: { locked: false }, after: { locked: true } }),
  })
}

export function audit(
  user: User,
  action: string,
  type: string,
  id: string,
  detail: Pick<AuditLogEntry, 'reason' | 'before' | 'after'> = {},
) {
  db.audit.unshift({
    id: nextId('aud'),
    at: nowIso(),
    actor: { id: user.id, name: user.name, role: user.roles[0] ?? 'planner' },
    action,
    entity: { type, id },
    ...detail,
  })
}
