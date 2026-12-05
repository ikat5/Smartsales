import {
  getGetBalanceScorecardMockHandler,
  getGetTerritoryMockHandler,
  getListSalesmenMockHandler,
  getListTerritoriesMockHandler,
  getRebalanceTerritoriesMockHandler,
  getUpdateTerritoryMockHandler,
} from '@/shared/api/generated/endpoints/territories/territories.msw'
import {
  getGetBeatMockHandler,
  getListBeatsMockHandler,
  getListDeferredVisitsMockHandler,
  getListWorkloadMockHandler,
  getOptimizeBeatsMockHandler,
} from '@/shared/api/generated/endpoints/beats/beats.msw'
import type {
  BalanceMetric,
  DeferredReason,
  DeferredVisitRow,
  Salesman,
  Territory,
  User,
} from '@/shared/api/generated/model'
import { businessDate, isDayOff, workingDays } from '../fixtures/calendar'
import { audit } from '../fixtures/db'
import { SALESMAN_OF_USER } from '../fixtures/users'
import { getBeat, world } from '../fixtures/world'
import { startJob } from '../lib/jobs'
import { rand } from '../lib/random'
import {
  bumpEtag,
  forbidden,
  guard,
  inScope,
  notFound,
  paginate,
  queryOf,
  withEtag,
} from '../lib/respond'
import { scenarioIs } from '../scenarios'

const visibleTerritories = (user: User) => world().territories.filter((t) => inScope(user, t.id))

const findTerritory = (id: string, user: User): Territory => {
  if (scenarioIs('forbidden_territory')) throw forbidden()
  const t = world().territories.find((x) => x.id === id)
  if (!t) throw notFound('Territory')
  if (!inScope(user, id)) throw forbidden()
  return t
}

function findSalesman(id: string, user: User): Salesman {
  const s = world().salesmen.find((x) => x.id === (id === 'me' ? SALESMAN_OF_USER[user.id] : id))
  if (!s) throw notFound('Salesman')
  if (!inScope(user, s.territoryIds[0])) throw forbidden()
  return s
}

function metrics(list: Territory[]): BalanceMetric[] {
  const minutes = list.map((t) => t.workload.medianDayMinutes)
  const mean = minutes.reduce((a, b) => a + b, 0) / Math.max(1, minutes.length)
  const spread =
    Math.sqrt(minutes.reduce((a, m) => a + (m - mean) ** 2, 0) / Math.max(1, minutes.length)) / mean
  const counts = list.map((t) => t.shopCount)
  const meanCount = counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length)
  const shopSpread =
    Math.sqrt(counts.reduce((a, c) => a + (c - meanCount) ** 2, 0) / Math.max(1, counts.length)) /
    meanCount
  const over = list.filter((t) => t.workload.worstDayMinutes > 480).length
  return [
    { key: 'workload_spread', current: spread * 1.32, proposed: spread, better: 'lower' },
    { key: 'shops_spread', current: shopSpread * 1.12, proposed: shopSpread, better: 'lower' },
    { key: 'travel_share', current: 0.41, proposed: 0.37, better: 'lower' },
    { key: 'over_shift_territories', current: over + 7, proposed: over, better: 'lower' },
  ]
}

export const territoryHandlers = [
  getListTerritoriesMockHandler(guard('territory.view', (_, user) => visibleTerritories(user))),
  getGetBalanceScorecardMockHandler(
    guard('territory.view', (_, user) => {
      const list = visibleTerritories(user)
      return {
        metrics: metrics(list),
        infeasibleTerritoryIds: list
          .filter((t) => t.workload.medianDayMinutes > 480)
          .map((t) => t.id),
      }
    }),
  ),
  getRebalanceTerritoriesMockHandler(
    guard('territory.edit', async ({ request }, user) => {
      const { reason } = await request.json()
      const job = startJob('allocate', { resultRef: { type: 'territories', id: 'territories' } })
      audit(user, 'territory.rebalance', 'job', job.jobId, { reason })
      return job
    }),
  ),
  getGetTerritoryMockHandler(
    guard('territory.view', ({ params, request }, user) =>
      withEtag(new URL(request.url).pathname, findTerritory(params.id, user)),
    ),
  ),
  getUpdateTerritoryMockHandler(
    guard('territory.edit', async ({ params, request }, user) => {
      const { reason, ...change } = await request.json()
      const t = findTerritory(params.id, user)
      bumpEtag(new URL(request.url).pathname, request)
      const before = Object.fromEntries(
        Object.keys(change).map((k) => [k, t[k as keyof Territory]]),
      )
      if (change.salesmanId) {
        // One territory per salesman in the demo data, so the two salesmen swap.
        const w = world()
        const other = w.territories.find((x) => x.salesmanId === change.salesmanId)
        const a = w.salesmen.find((s) => s.id === change.salesmanId)
        const b = w.salesmen.find((s) => s.id === t.salesmanId)
        if (other && a && b) {
          other.salesmanId = b.id
          b.territoryIds = [other.id]
          a.territoryIds = [t.id]
        }
      }
      Object.assign(t, change)
      audit(user, 'territory.update', 'territory', t.id, { reason, before, after: change })
      return { ...t }
    }),
  ),
  getListSalesmenMockHandler(
    guard('territory.view', (_, user) =>
      world().salesmen.filter((s) => inScope(user, s.territoryIds[0])),
    ),
  ),
]

const DEFERRED: readonly { reason: DeferredReason; upTo: number; suggestion?: string }[] = [
  { reason: 'missing_location', upTo: 0.5, suggestion: 'Add a location in the manual queue' },
  { reason: 'shift_limit', upTo: 0.72, suggestion: 'Move to a neighbouring territory' },
  { reason: 'frequency_conflict', upTo: 0.84, suggestion: 'Lower the visit frequency' },
  { reason: 'capacity', upTo: 0.92 },
  { reason: 'unreachable', upTo: 0.98, suggestion: 'Check the location: it is across a river' },
  { reason: 'other', upTo: 1 },
]

let deferred: DeferredVisitRow[] | undefined
export function deferredVisits(): DeferredVisitRow[] {
  if (deferred) return deferred
  const w = world()
  deferred = w.shops.flatMap((shop, i): DeferredVisitRow[] => {
    if (i % 40 !== 0 || shop.status === 'closed') return []
    const r = rand(i, 120)
    const kind =
      shop.locationStatus === 'missing'
        ? DEFERRED[0]
        : DEFERRED.find((d) => d.reason !== 'missing_location' && r < d.upTo)
    const salesman = w.salesmen.find((s) => s.territoryIds[0] === shop.territoryId)
    if (!kind || !salesman) return []
    return [
      {
        visit: {
          shopId: shop.id,
          salesmanId: salesman.id,
          reason: kind.reason,
          ...(kind.suggestion && { suggestion: kind.suggestion }),
        },
        shop,
        salesman: { id: salesman.id, name: salesman.name },
      },
    ]
  })
  return deferred
}

export const beatHandlers = [
  getListBeatsMockHandler(
    guard('territory.view', ({ request }, user) => {
      const q = queryOf(request)
      const salesman = findSalesman(q.get('salesmanId') ?? '', user)
      return workingDays(q.get('from') ?? businessDate(), q.get('to') ?? businessDate()).map((d) =>
        getBeat(salesman, d),
      )
    }),
  ),
  getOptimizeBeatsMockHandler(
    guard('beat.optimize', async ({ request }, user) => {
      const body = await request.json()
      const job = startJob('optimize_routes', { resultRef: { type: 'beats', id: body.from } })
      audit(user, 'beats.optimize', 'job', job.jobId, { after: body })
      return job
    }),
  ),
  getListWorkloadMockHandler(
    guard('territory.view', (_, user) => {
      const w = world()
      return visibleTerritories(user).flatMap((t) => {
        const s = w.salesmen.find((x) => x.id === t.salesmanId)
        if (!s) return []
        const beats = workingDays(businessDate(), businessDate()).map((d) => getBeat(s, d))
        return [
          {
            salesman: { id: s.id, name: s.name },
            shiftMinutes: s.shiftMinutes,
            medianDayMinutes: t.workload.medianDayMinutes,
            worstDayMinutes: t.workload.worstDayMinutes,
            travelMinutesPerDay: beats[0]?.totalTravelMinutes ?? 0,
            visitsPerWeek: t.workload.visitsPerWeek,
          },
        ]
      })
    }),
  ),
  getListDeferredVisitsMockHandler(
    guard('territory.view', ({ request }, user) => {
      const q = queryOf(request)
      return paginate(
        request,
        deferredVisits().filter(
          (d) =>
            inScope(user, d.shop.territoryId) &&
            (!q.get('reason') || d.visit.reason === q.get('reason')) &&
            (!q.get('salesmanId') || d.visit.salesmanId === q.get('salesmanId')),
        ),
      )
    }),
  ),
  getGetBeatMockHandler(
    guard('territory.view', ({ params }, user) => {
      const salesman = findSalesman(params.salesmanId, user)
      if (isDayOff(params.date)) throw notFound('A route on this day')
      const w = world()
      const beat = getBeat(salesman, params.date)
      const depot = w.depots.get(salesman.depotId) ?? [90.4, 23.77]
      return {
        beat,
        salesman,
        depot: { lng: depot[0], lat: depot[1] },
        shops: beat.visits.flatMap((v) => w.shopById.get(v.shopId) ?? []),
      }
    }),
  ),
]
