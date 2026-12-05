import {
  getCreateExportMockHandler,
  getDownloadExportMockHandler,
  getListExportsMockHandler,
} from '@/shared/api/generated/endpoints/exports/exports.msw'
import {
  getGetFairnessMockHandler,
  getGetKpisMockHandler,
  getGetOverviewMockHandler,
} from '@/shared/api/generated/endpoints/reports/reports.msw'
import {
  getCreateHolidayMockHandler,
  getDeleteHolidayMockHandler,
  getGetConstraintsMockHandler,
  getInviteUserMockHandler,
  getListHolidaysMockHandler,
  getListRolesMockHandler,
  getListUsersMockHandler,
  getUpdateConstraintsMockHandler,
  getUpdateProductMockHandler,
  getUpdateUserMockHandler,
} from '@/shared/api/generated/endpoints/settings/settings.msw'
import type {
  ExportRecord,
  FairnessDimension,
  FairnessRow,
  KpiKey,
  KpiSeries,
  Measured,
  Shop,
  User,
} from '@/shared/api/generated/model'
import { toCsv } from '@/shared/lib/csv'
import { addMonths, monthPeriod } from '@/shared/lib/dates'
import { businessDate, holidays, lastMonth, planMonth } from '../fixtures/calendar'
import { audit, db, nextId, nowIso } from '../fixtures/db'
import { productById, productionRow } from '../fixtures/forecasts'
import { cores, shopTargetRow, sumsByTerritory } from '../fixtures/targets'
import { permissionsFor, roles, users } from '../fixtures/users'
import { getBeat, world } from '../fixtures/world'
import { startJob } from '../lib/jobs'
import { normal, rand } from '../lib/random'
import { bumpEtag, guard, notFound, problem, queryOf, withEtag } from '../lib/respond'
import { deferredVisits } from './territories'

const UNIT_PRICE_BDT = 38
const EXPORT_ROWS = 5000

function exportCsv(e: ExportRecord): string {
  const w = world()
  const place = (s: Shop | undefined) =>
    e.includeLocation ? [s?.location?.lat, s?.location?.lng] : []
  const placeHeader = e.includeLocation ? ['lat', 'lng'] : []
  const personHeader = e.includePersonal ? ['salesman_name'] : []
  if (e.kind === 'targets') {
    return toCsv([
      [
        'shop_code',
        'shop_name',
        'target_units',
        'number_type',
        'period',
        'confidence',
        ...personHeader,
        ...placeHeader,
      ],
      ...w.shops.slice(0, EXPORT_ROWS).map((s, i) => {
        const r = shopTargetRow(i, planMonth('M1'))
        return [
          r.code,
          r.name,
          r.target.final.value,
          r.target.final.type,
          r.target.period.start.slice(0, 7),
          r.target.confidence,
          ...(e.includePersonal ? [r.salesman?.name] : []),
          ...place(s),
        ]
      }),
    ])
  }
  if (e.kind === 'production') {
    return toCsv([
      ['sku', 'product', 'month', 'demand_forecast', 'net_requirement', 'unit'],
      ...w.products.flatMap((p) =>
        (['M1', 'M2'] as const).map((h) => {
          const r = productionRow(p, h, 'base')
          return [p.sku, p.name, planMonth(h), r.demand.value, r.netRequirement, p.unit]
        }),
      ),
    ])
  }
  if (e.kind === 'beats') {
    return toCsv([
      ['salesman_code', 'date', 'seq', 'shop_code', 'arrive', ...personHeader, ...placeHeader],
      ...w.salesmen.flatMap((s) =>
        getBeat(s, businessDate()).visits.map((v) => {
          const shop = w.shopById.get(v.shopId)
          return [
            s.code,
            businessDate(),
            v.seq,
            shop?.code,
            v.arrive,
            ...(e.includePersonal ? [s.name] : []),
            ...place(shop),
          ]
        }),
      ),
    ])
  }
  if (e.kind === 'audit') {
    return toCsv([
      ['at', 'action', 'entity', 'reason', ...(e.includePersonal ? ['actor'] : [])],
      ...db.audit.map((a) => [
        a.at,
        a.action,
        `${a.entity.type}/${a.entity.id}`,
        a.reason,
        ...(e.includePersonal ? [a.actor.name] : []),
      ]),
    ])
  }
  return toCsv([
    ['shop_code', 'shop_name', 'type', 'district', 'status', ...placeHeader],
    ...w.shops
      .slice(0, EXPORT_ROWS)
      .map((s) => [s.code, s.name, s.type, s.district, s.status, ...place(s)]),
  ])
}

export const exportHandlers = [
  getListExportsMockHandler(
    guard('export.create', (_, user) => db.exports.filter((e) => e.createdBy.id === user.id)),
  ),
  getCreateExportMockHandler(
    guard('export.create', async ({ request }, user) => {
      const body = await request.json()
      if ((body.includeLocation || body.includePersonal) && !body.reason?.trim()) {
        throw problem(422, 'Reason required', 'Say why personal or location data is needed.', [
          { field: 'reason', message: 'Required' },
        ])
      }
      const record: ExportRecord = {
        id: nextId('exp'),
        kind: body.kind,
        status: 'running',
        createdAt: nowIso(),
        createdBy: { id: user.id, name: user.name },
        includePersonal: body.includePersonal,
        includeLocation: body.includeLocation,
      }
      const job = startJob('export', {
        resultRef: { type: 'export', id: record.id },
        onDone: () => {
          record.status = 'succeeded'
          record.rows = exportCsv(record).split('\r\n').length - 1
        },
      })
      db.exports.unshift(record)
      audit(user, 'export.create', 'export', record.id, {
        ...(body.reason && { reason: body.reason }),
        after: body,
      })
      return job
    }),
  ),
  getDownloadExportMockHandler(
    guard('export.create', ({ params }, user) => {
      const record = db.exports.find((e) => e.id === params.id && e.createdBy.id === user.id)
      if (!record || record.status !== 'succeeded') throw notFound('Export')
      audit(user, 'export.download', 'export', record.id)
      return exportCsv(record)
    }),
  ),
]

const series = (
  key: KpiKey,
  better: KpiSeries['better'],
  start: number,
  end: number,
  noise: number,
  goal?: number,
): KpiSeries => ({
  key,
  better,
  ...(goal !== undefined && { goal }),
  points: Array.from({ length: 8 }, (_, i) => {
    const value =
      start + ((end - start) * i) / 7 + normal(i, key.length * 31 + key.charCodeAt(0)) * noise
    return {
      period: monthPeriod(addMonths(businessDate().slice(0, 7), i - 8)),
      value: key === 'unexplained_overrides' ? Math.max(0, Math.round(value)) : value,
    }
  }),
})

const isDimension = (v: string | null): v is FairnessDimension =>
  v === 'district' || v === 'urban_rural' || v === 'shop_type'

export const reportHandlers = [
  getGetOverviewMockHandler(
    guard('target.view', ({ request }) => {
      const month = queryOf(request).get('month') ?? planMonth('M1')
      const sums = [...sumsByTerritory(month).values()]
      const total = (f: (s: (typeof sums)[number]) => number) => sums.reduce((n, s) => n + f(s), 0)
      const w = world()
      const target = total((s) => s.final) * UNIT_PRICE_BDT
      const actual = total((s) => s.actual) * UNIT_PRICE_BDT
      const forecast = target * 0.968
      const measure = (
        value: number,
        type: Measured['type'],
        period: Measured['period'],
        source: Measured['source'],
        extra: Partial<Measured> = {},
      ): Measured => ({ value, unit: 'BDT', type, period, source, ...extra })
      return {
        approvedTarget: measure(target, 'approved_target', monthPeriod(month), {
          kind: 'model',
          ref: 'target-policy v4.2',
        }),
        actualSales: measure(actual, 'actual_sales', lastMonth(), {
          kind: 'upload',
          ref: 'sales_nov.csv',
        }),
        forecast: measure(
          forecast,
          'forecast',
          monthPeriod(month),
          { kind: 'model', ref: 'demand-lgbm 2026.11' },
          {
            range: { p10: forecast * 0.91, p50: forecast, p90: forecast * 1.1 },
            confidence: 'medium',
          },
        ),
        feasibleProduction: measure(forecast * 0.985, 'feasible_production', monthPeriod(month), {
          kind: 'erp',
          ref: 'Factory capacity',
        }),
        locationCoverage: w.shops.filter((s) => s.locationStatus === 'ok').length / w.shops.length,
        pendingTargets: total((s) => s.pending),
        lowConfidenceTargets: total((s) => s.low),
        overShiftSalesmen: w.territories.filter((t) => t.workload.worstDayMinutes > 480).length,
        deferredVisits: deferredVisits().length,
        planAwaitingApproval: db.plans.some((p) => p.status === 'pending_approval'),
        trend: Array.from({ length: 9 }, (_, i) => {
          const m = monthPeriod(addMonths(businessDate().slice(0, 7), i - 9))
          const base = actual * (0.88 + i * 0.014 + rand(i, 600) * 0.04)
          return [
            measure(base, 'actual_sales', m, { kind: 'erp', ref: 'ERP' }),
            measure(base * (1.01 + rand(i, 601) * 0.07), 'historical_target', m, {
              kind: 'erp',
              ref: 'ERP targets',
            }),
          ]
        }).flat(),
      }
    }),
  ),
  getGetFairnessMockHandler(
    guard('target.view', ({ request }) => {
      const requested = queryOf(request).get('dimension')
      const dimension = isDimension(requested) ? requested : 'district'
      const keyOf = (s: Shop) =>
        dimension === 'district' ? s.district : dimension === 'shop_type' ? s.type : s.urbanRural
      const acc = new Map<
        string,
        { shops: number; final: number; actual: number; low: number; over: number }
      >()
      const list = cores(planMonth('M1'))
      const all = { final: 0, actual: 0 }
      world().shops.forEach((s, i) => {
        const c = list[i]
        if (!c) return
        const g = acc.get(keyOf(s)) ?? { shops: 0, final: 0, actual: 0, low: 0, over: 0 }
        // Two districts carry a deliberate bias so the report has something to find.
        const final =
          c.final * (s.district === 'Bandarban' || s.district === 'Sunamganj' ? 1.14 : 1)
        g.shops++
        g.final += final
        g.actual += c.actual
        g.low += c.confidence === 'low' ? 1 : 0
        g.over += c.status === 'overridden' ? 1 : 0
        all.final += final
        all.actual += c.actual
        acc.set(keyOf(s), g)
      })
      return {
        dimension,
        overallTargetToActual: all.final / all.actual,
        tolerance: 0.08,
        rows: [...acc].map(([group, g], i): FairnessRow => ({
          group,
          shops: g.shops,
          targetToActual: g.final / g.actual,
          lowConfidenceShare: g.low / g.shops,
          overrideShare: g.over / g.shops,
          wape: 0.12 + rand(i, 610) * 0.1,
        })),
      }
    }),
  ),
  getGetKpisMockHandler(
    guard('target.view', () => [
      series('travel_minutes', 'lower', 162, 138, 3, 130),
      series('workload_spread', 'lower', 0.34, 0.21, 0.012, 0.15),
      series('mae_m1', 'lower', 61, 48, 2.5),
      series('mae_m2', 'lower', 84, 71, 3.5),
      series('wape_m1', 'lower', 0.19, 0.137, 0.008, 0.15),
      series('wape_m2', 'lower', 0.26, 0.204, 0.01, 0.2),
      series('bias_m1', 'zero', 0.05, 0.016, 0.008, 0),
      series('bias_m2', 'zero', 0.08, 0.031, 0.01, 0),
      series('interval_coverage', 'target', 0.71, 0.785, 0.012, 0.8),
      series('acceptance_rate', 'higher', 0.58, 0.81, 0.02, 0.8),
      series('unexplained_overrides', 'lower', 34, 0, 2, 0),
    ]),
  ),
]

const findUser = (id: string): User => {
  const user = users.find((u) => u.id === id)
  if (!user) throw notFound('User')
  return user
}

export const settingsHandlers = [
  getListUsersMockHandler(guard('settings.manage', () => users)),
  getInviteUserMockHandler(
    guard('settings.manage', async ({ request }, actor) => {
      const body = await request.json()
      if (users.some((u) => u.email === body.email))
        throw problem(422, 'Already invited', 'This email is already in use.', [
          { field: 'email', message: 'Already in use' },
        ])
      const user: User = {
        id: nextId('usr'),
        tenantId: actor.tenantId,
        permissions: permissionsFor(body.roles),
        locale: 'bn',
        digitPref: 'beng',
        ...body,
      }
      users.push(user)
      audit(actor, 'user.invite', 'user', user.id, { after: { roles: body.roles } })
      return user
    }),
  ),
  getUpdateUserMockHandler(
    guard('settings.manage', async ({ params, request }, actor) => {
      const body = await request.json()
      const user = findUser(params.id)
      if (user.id === actor.id)
        throw problem(422, 'Not allowed', 'You cannot change your own role.')
      const before = { roles: user.roles, territoryScope: user.territoryScope }
      Object.assign(user, body, { permissions: permissionsFor(body.roles) })
      audit(actor, 'user.update', 'user', user.id, { before, after: body })
      return { ...user }
    }),
  ),
  getListRolesMockHandler(guard('settings.manage', () => roles)),
  getUpdateProductMockHandler(
    guard('settings.manage', async ({ params, request }, actor) => {
      const body = await request.json()
      const product = productById(params.id)
      if (!product) throw notFound('Product')
      const before = { packSize: product.packSize, leadTimeDays: product.leadTimeDays }
      Object.assign(product, body)
      audit(actor, 'product.update', 'product', product.id, { before, after: body })
      return { ...product }
    }),
  ),
  getGetConstraintsMockHandler(
    guard('settings.manage', ({ request }) =>
      withEtag(new URL(request.url).pathname, db.constraints),
    ),
  ),
  getUpdateConstraintsMockHandler(
    guard('settings.manage', async ({ request }, actor) => {
      bumpEtag(new URL(request.url).pathname, request)
      const before = db.constraints
      db.constraints = await request.json()
      audit(actor, 'constraints.update', 'constraints', 'constraints', {
        before,
        after: db.constraints,
      })
      return db.constraints
    }),
  ),
  getListHolidaysMockHandler(
    guard(null, () => [...holidays].sort((a, b) => a.start.localeCompare(b.start))),
  ),
  getCreateHolidayMockHandler(
    guard('settings.manage', async ({ request }, actor) => {
      const body = await request.json()
      if (body.end < body.start)
        throw problem(422, 'Dates out of order', 'The last day is before the first day.', [
          { field: 'end', message: 'Before start' },
        ])
      const holiday = { id: nextId('hol'), ...body }
      holidays.push(holiday)
      audit(actor, 'holiday.create', 'holiday', holiday.id, { after: body })
      return holiday
    }),
  ),
  getDeleteHolidayMockHandler(
    guard('settings.manage', ({ params }, actor) => {
      const index = holidays.findIndex((h) => h.id === params.id)
      if (index < 0) throw notFound('Holiday')
      const [removed] = holidays.splice(index, 1)
      audit(actor, 'holiday.delete', 'holiday', String(params.id), { before: removed })
    }),
  ),
]
