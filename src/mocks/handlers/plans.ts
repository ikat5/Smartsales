import { getListAuditEntriesMockHandler } from '@/shared/api/generated/endpoints/audit/audit.msw'
import {
  getCancelJobMockHandler,
  getGetJobMockHandler,
  getListJobsMockHandler,
} from '@/shared/api/generated/endpoints/jobs/jobs.msw'
import {
  getComparePlansMockHandler,
  getCreatePlanMockHandler,
  getDecidePlanMockHandler,
  getGetPlanChecklistMockHandler,
  getGetPlanMockHandler,
  getListApprovalsMockHandler,
  getListPlansMockHandler,
  getPublishPlanMockHandler,
  getRestorePlanMockHandler,
  getSubmitPlanMockHandler,
} from '@/shared/api/generated/endpoints/plans/plans.msw'
import type {
  Approval,
  ChecklistItem,
  PlanDiffRow,
  PlanStatus,
  PlanVersion,
  User,
} from '@/shared/api/generated/model'
import { planMonth } from '../fixtures/calendar'
import { audit, db, nextId, nowIso } from '../fixtures/db'
import { demandMeasure, productionRow } from '../fixtures/forecasts'
import { sumsByTerritory } from '../fixtures/targets'
import { world } from '../fixtures/world'
import { allJobs, cancelJob, getJob, isActive } from '../lib/jobs'
import { rand } from '../lib/random'
import {
  conflict,
  guard,
  notFound,
  paginate,
  problem,
  queryOf,
  simulateConflict,
} from '../lib/respond'
import { scenarioIs } from '../scenarios'
import { reconciliation } from './targets'

const find = (id: string): PlanVersion => {
  const plan = db.plans.find((p) => p.id === id)
  if (!plan) throw notFound('Plan version')
  return plan
}

function transition(plan: PlanVersion, from: PlanStatus[], to: PlanStatus, request: Request) {
  simulateConflict()
  const sent = request.headers.get('If-Match')
  if (sent && sent !== plan.etag)
    throw conflict('Someone changed this plan version after you opened it.')
  if (!from.includes(plan.status))
    throw problem(422, 'Not allowed', `A ${plan.status} version cannot become ${to}.`)
  plan.status = to
  plan.etag = `"${plan.id}-${nextId('e')}"`
}

function addDraft(name: string, based: PlanVersion, user: User): PlanVersion {
  const number = Math.max(...db.plans.map((p) => p.number)) + 1
  const plan: PlanVersion = {
    id: `plan-${number}`,
    number,
    name,
    status: 'draft',
    validFrom: `${planMonth('M1')}-01`,
    createdBy: { id: user.id, name: user.name },
    createdAt: nowIso(),
    basedOnVersionId: based.id,
    kpis: { ...based.kpis },
    etag: `"plan-${number}-1"`,
  }
  db.plans.unshift(plan)
  return plan
}

function checklist(user: User): ChecklistItem[] {
  const sums = [...sumsByTerritory(planMonth('M1')).values()]
  const unresolved = reconciliation(planMonth('M1'), user).rows.filter((r) => !r.feasible).length
  const longDays = world().territories.filter((t) => t.workload.medianDayMinutes > 480).length
  const low = sums.reduce((n, s) => n + s.low, 0)
  const short = world().products.filter((p) => {
    const row = productionRow(p, 'M1', 'base')
    return row.netRequirement > (row.feasibleProduction?.value ?? Infinity)
  }).length
  return [
    { key: 'low_confidence_reviewed', ok: low < 1000, count: low },
    { key: 'overrides_explained', ok: true, count: 0 },
    { key: 'reconciliation_reviewed', ok: unresolved === 0, count: unresolved },
    {
      key: 'routes_feasible',
      ok: longDays === 0 && !scenarioIs('infeasible_territory'),
      count: longDays,
    },
    { key: 'production_reviewed', ok: short === 0, count: short },
  ]
}

function diff(base: PlanVersion, other: PlanVersion): PlanDiffRow[] {
  const w = world()
  const a = base.number
  const b = other.number
  const sums = sumsByTerritory(planMonth('M1'))
  const scale = (n: number) =>
    (db.plans.find((p) => p.number === n)?.kpis.totalTargetUnits ?? 5e6) / 5.2e6
  return [
    ...w.territories.flatMap((t, i): PlanDiffRow[] => {
      const shops = (n: number) =>
        t.shopCount + Math.round((rand(i, 200 + n) - 0.5) * 60 * (rand(i, 250 + n) < 0.35 ? 1 : 0))
      return shops(a) === shops(b)
        ? []
        : [
            {
              kind: 'territory',
              entity: { id: t.id, name: t.name },
              before: shops(a),
              after: shops(b),
            },
          ]
    }),
    ...w.salesmen.map((s, i): PlanDiffRow => {
      const value = (n: number) =>
        Math.round(
          (sums.get(s.territoryIds[0] ?? '')?.final ?? 0) *
            scale(n) *
            (1 + (rand(i, 300 + n) - 0.5) * 0.06),
        )
      return {
        kind: 'salesman_target',
        entity: { id: s.id, name: s.name },
        before: value(a),
        after: value(b),
      }
    }),
    ...w.products.slice(0, 120).map((p, i): PlanDiffRow => {
      const value = (n: number) =>
        Math.round(demandMeasure(p, 'M1').value * scale(n) * (1 + (rand(i, 400 + n) - 0.5) * 0.08))
      return {
        kind: 'product_target',
        entity: { id: p.id, name: p.name },
        before: value(a),
        after: value(b),
      }
    }),
  ]
}

export const planHandlers = [
  getListPlansMockHandler(
    guard(null, ({ request }) => {
      const status = queryOf(request).get('status')
      return db.plans.filter((p) => !status || p.status === status)
    }),
  ),
  getCreatePlanMockHandler(
    guard('target.override', async ({ request }, user) => {
      const body = await request.json()
      const plan = addDraft(body.name, find(body.basedOnVersionId), user)
      audit(user, 'plan.create', 'plan', plan.id, {
        after: { name: plan.name, basedOn: plan.basedOnVersionId },
      })
      return plan
    }),
  ),
  getComparePlansMockHandler(
    guard('target.view', ({ params }) => {
      const base = find(params.id)
      const other = find(params.otherId)
      return { base, other, rows: diff(base, other) }
    }),
  ),
  getGetPlanChecklistMockHandler(guard('target.view', (_, user) => checklist(user))),
  getListApprovalsMockHandler(
    guard('target.view', ({ params }) => db.approvals.filter((a) => a.planVersionId === params.id)),
  ),
  getSubmitPlanMockHandler(
    guard('target.override', ({ params, request }, user) => {
      const plan = find(params.id)
      transition(plan, ['draft'], 'pending_approval', request)
      audit(user, 'plan.submit', 'plan', plan.id, {
        before: { status: 'draft' },
        after: { status: plan.status },
      })
      return plan
    }),
  ),
  getDecidePlanMockHandler(
    guard('plan.approve', async ({ params, request }, user) => {
      const body = await request.json()
      const plan = find(params.id)
      const to = { approved: 'approved', rejected: 'rejected', changes_requested: 'draft' } as const
      transition(plan, ['pending_approval'], to[body.decision], request)
      const approval: Approval = {
        id: nextId('apr'),
        planVersionId: plan.id,
        decision: body.decision,
        actor: { id: user.id, name: user.name },
        comment: body.comment,
        checklist: body.checklist,
        at: nowIso(),
      }
      db.approvals.unshift(approval)
      audit(user, `plan.${body.decision}`, 'plan', plan.id, {
        reason: body.comment,
        before: { status: 'pending_approval' },
        after: { status: plan.status },
      })
      return approval
    }),
  ),
  getPublishPlanMockHandler(
    guard('plan.publish', ({ params, request }, user) => {
      const plan = find(params.id)
      transition(plan, ['approved'], 'published', request)
      for (const p of db.plans) if (p.status === 'published' && p !== plan) p.status = 'superseded'
      audit(user, 'plan.publish', 'plan', plan.id, {
        before: { status: 'approved' },
        after: { status: 'published' },
      })
      return plan
    }),
  ),
  getRestorePlanMockHandler(
    guard('plan.restore', async ({ params, request }, user) => {
      const { reason } = await request.json()
      const source = find(params.id)
      const plan = addDraft(`${source.name} (restored)`, source, user)
      audit(user, 'plan.restore', 'plan', plan.id, { reason, after: { restoredFrom: source.id } })
      return plan
    }),
  ),
  getGetPlanMockHandler(guard(null, ({ params }) => find(params.id))),
]

export const auditHandlers = [
  getListAuditEntriesMockHandler(
    guard('audit.view', ({ request }) => {
      const q = queryOf(request)
      return paginate(
        request,
        db.audit.filter(
          (e) =>
            (!q.get('action') || e.action === q.get('action')) &&
            (!q.get('actorId') || e.actor.id === q.get('actorId')) &&
            (!q.get('entityType') || e.entity.type === q.get('entityType')) &&
            (!q.get('entityId') || e.entity.id === q.get('entityId')) &&
            (!q.get('from') || e.at.slice(0, 10) >= (q.get('from') ?? '')) &&
            (!q.get('to') || e.at.slice(0, 10) <= (q.get('to') ?? '')),
        ),
      )
    }),
  ),
]

export const jobHandlers = [
  getListJobsMockHandler(
    guard(null, ({ request }) =>
      allJobs().filter((j) => queryOf(request).get('active') !== 'true' || isActive(j)),
    ),
  ),
  getCancelJobMockHandler(
    guard('job.cancel', ({ params }, user) => {
      const job = cancelJob(params.id)
      if (!job) throw notFound('Job')
      audit(user, 'job.cancel', 'job', job.id)
      return job
    }),
  ),
  getGetJobMockHandler(
    guard(null, ({ params }) => {
      const job = getJob(params.id)
      if (!job) throw notFound('Job')
      return job
    }),
  ),
]
