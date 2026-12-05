import {
  getAcceptTargetMockHandler,
  getAllocateTargetsMockHandler,
  getGetReconciliationMockHandler,
  getGetTargetMockHandler,
  getListTargetsMockHandler,
  getOverrideTargetMockHandler,
} from '@/shared/api/generated/endpoints/targets/targets.msw'
import type {
  InfeasibleReason,
  Reconciliation,
  ReconciliationRow,
  TargetRow,
  User,
} from '@/shared/api/generated/model'
import { planMonth } from '../fixtures/calendar'
import { audit, nowIso } from '../fixtures/db'
import {
  accepted,
  aggregateRow,
  cores,
  measuredTarget,
  overrides,
  shopTargetRow,
  sumsByTerritory,
  targetRevision,
  touchTarget,
  versions,
} from '../fixtures/targets'
import { world } from '../fixtures/world'
import { startJob } from '../lib/jobs'
import { rand } from '../lib/random'
import {
  conflict,
  forbidden,
  guard,
  inScope,
  notFound,
  paginate,
  problem,
  queryOf,
  simulateConflict,
} from '../lib/respond'
import { scenarioIs } from '../scenarios'

let listCache: { key: string; indexes: number[] } | undefined

/** Filtering and sorting 50k rows on every page request would make scrolling stutter. */
function shopIndexes(q: URLSearchParams, user: User, month: string): number[] {
  const filters = [
    'q',
    'territoryId',
    'salesmanId',
    'confidence',
    'flag',
    'reviewStatus',
    'sort',
  ].map((k) => q.get(k))
  const key = JSON.stringify([filters, month, user.territoryScope, targetRevision()])
  if (listCache?.key === key) return listCache.indexes
  const [rawText, territoryId, salesmanId, confidence, flag, status, sort] = filters
  const text = rawText?.trim().toLowerCase()
  const { shops, territories } = world()
  const list = cores(month)
  const territoryOfSalesman = territories.find((t) => t.salesmanId === salesmanId)?.id
  const indexes: number[] = []
  shops.forEach((s, i) => {
    const c = list[i]
    if (!c || s.status === 'closed' || !inScope(user, s.territoryId)) return
    if (territoryId && s.territoryId !== territoryId) return
    if (salesmanId && s.territoryId !== territoryOfSalesman) return
    if (confidence && c.confidence !== confidence) return
    if (flag && !c.flags.some((f) => f === flag)) return
    if (status && c.status !== status) return
    if (
      text &&
      !s.name.toLowerCase().includes(text) &&
      !s.nameBn?.includes(text) &&
      !s.code.toLowerCase().includes(text)
    )
      return
    indexes.push(i)
  })
  if (sort) {
    const field = sort.replace('-', '')
    const direction = sort.startsWith('-') ? -1 : 1
    const valueOf = (i: number) => {
      const c = list[i]
      if (!c) return 0
      return field === 'value' ? c.final : c.final / Math.max(1, c.actual)
    }
    indexes.sort((a, b) =>
      field === 'name'
        ? direction * (shops[a]?.name ?? '').localeCompare(shops[b]?.name ?? '')
        : direction * (valueOf(a) - valueOf(b)),
    )
  }
  listCache = { key, indexes }
  return indexes
}

const monthOf = (q: URLSearchParams) => q.get('month') ?? planMonth('M1')

function parseId(id: string) {
  const m = /^tgt-(shop|sm|ter)-(\d+)-(\d{4})(\d{2})$/.exec(id)
  if (!m) throw notFound('Target')
  return { level: m[1], index: Number(m[2]) - 1, month: `${m[3]}-${m[4]}` }
}

function findRow(id: string, user: User): TargetRow {
  const { level, index, month } = parseId(id)
  if (level === 'shop' && !world().shops[index]) throw notFound('Target')
  const row =
    level === 'shop'
      ? shopTargetRow(index, month)
      : aggregateRow(level === 'sm' ? 'salesman' : 'territory', index, month)
  if (!row) throw notFound('Target')
  if (!inScope(user, row.territory?.id)) throw forbidden()
  return row
}

function checkVersion(request: Request, row: TargetRow) {
  simulateConflict()
  const sent = request.headers.get('If-Match')
  if (sent && sent !== `"${row.target.version}"`)
    throw conflict('Someone changed this target after you opened it.')
}

export function reconciliation(month: string, user: User): Reconciliation {
  const sums = sumsByTerritory(month)
  const rows = world().territories.flatMap((t, i): ReconciliationRow[] => {
    const s = sums.get(t.id)
    if (!s || !inScope(user, t.id)) return []
    const forced = scenarioIs('infeasible_territory') && i === 0
    const infeasible = forced || i === 12 || i === 33 || i === 47
    const lift = forced
      ? 0.31
      : infeasible
        ? 0.12 + rand(i, 130) * 0.08
        : (rand(i, 131) - 0.5) * 0.01
    const planned = Math.round(s.final * (1 + lift))
    const reason: InfeasibleReason =
      i === 33 ? 'production_limit' : i === 47 ? 'locked_territory' : 'shift_capacity'
    return [
      {
        territory: { id: t.id, name: t.name },
        planned: {
          ...measuredTarget(planned, month),
          source: { kind: 'manual', ref: 'Head office plan' },
        },
        bottomUp: measuredTarget(s.final, month),
        gap: planned - s.final,
        feasible: !infeasible,
        ...(infeasible && { infeasibleReason: reason }),
      },
    ]
  })
  const planned = rows.reduce((n, r) => n + r.planned.value, 0)
  const bottomUp = rows.reduce((n, r) => n + r.bottomUp.value, 0)
  return {
    planned: {
      ...measuredTarget(planned, month),
      source: { kind: 'manual', ref: 'Head office plan' },
    },
    bottomUp: measuredTarget(bottomUp, month),
    gap: planned - bottomUp,
    rows: rows.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)),
  }
}

export const targetHandlers = [
  getListTargetsMockHandler(
    guard('target.view', ({ request }, user) => {
      const q = queryOf(request)
      const month = monthOf(q)
      const level = q.get('level') ?? 'shop'
      if (level === 'salesman' || level === 'territory') {
        const text = q.get('q')?.toLowerCase()
        const rows = world().territories.flatMap((t, i) =>
          inScope(user, t.id) ? (aggregateRow(level, i, month) ?? []) : [],
        )
        return paginate(
          request,
          rows.filter(
            (r) =>
              (!text ||
                r.name.toLowerCase().includes(text) ||
                r.code.toLowerCase().includes(text)) &&
              (!q.get('territoryId') || r.territory?.id === q.get('territoryId')) &&
              (!q.get('confidence') || r.target.confidence === q.get('confidence')),
          ),
        )
      }
      const page = paginate(request, shopIndexes(q, user, month))
      return { ...page, items: page.items.map((i) => shopTargetRow(i, month)) }
    }),
  ),
  getGetReconciliationMockHandler(
    guard('target.view', ({ request }, user) => reconciliation(monthOf(queryOf(request)), user)),
  ),
  getAllocateTargetsMockHandler(
    guard('target.override', async ({ request }, user) => {
      const { reason } = await request.json()
      const job = startJob('allocate', { resultRef: { type: 'targets', id: 'targets' } })
      audit(user, 'targets.allocate', 'job', job.jobId, { reason })
      return job
    }),
  ),
  getGetTargetMockHandler(guard('target.view', ({ params }, user) => findRow(params.id, user))),
  getOverrideTargetMockHandler(
    guard('target.override', async ({ params, request }, user) => {
      const body = await request.json()
      const row = findRow(params.id, user)
      if (row.target.level !== 'shop')
        throw problem(422, 'Not editable', 'Change shop targets instead.')
      if (body.reason.trim().length < 10) {
        throw problem(422, 'Reason is too short', 'Explain the change in at least 10 characters.', [
          { field: 'reason', message: 'Too short' },
        ])
      }
      checkVersion(request, row)
      const { index, month } = parseId(params.id)
      overrides.set(params.id, {
        value: body.value,
        reason: body.reason,
        actor: { id: user.id, name: user.name },
        at: nowIso(),
      })
      versions.set(params.id, row.target.version + 1)
      touchTarget(index, month)
      audit(user, 'target.override', 'target', params.id, {
        reason: body.reason,
        before: { value: row.target.final.value },
        after: { value: body.value, reasonCode: body.reasonCode },
      })
      return findRow(params.id, user)
    }),
  ),
  getAcceptTargetMockHandler(
    guard('target.override', ({ params, request }, user) => {
      const row = findRow(params.id, user)
      checkVersion(request, row)
      const { index, month } = parseId(params.id)
      accepted.add(params.id)
      versions.set(params.id, row.target.version + 1)
      touchTarget(index, month)
      audit(user, 'target.accept', 'target', params.id, {
        after: { value: row.target.final.value },
      })
      return findRow(params.id, user)
    }),
  ),
]
