import {
  getGetForecastMockHandler,
  getListForecastScenariosMockHandler,
  getListForecastsMockHandler,
  getListProductsMockHandler,
  getRunForecastMockHandler,
} from '@/shared/api/generated/endpoints/forecasts/forecasts.msw'
import {
  getGetProductionPlanMockHandler,
  getUpdateProductionRowMockHandler,
} from '@/shared/api/generated/endpoints/production/production.msw'
import type {
  ForecastRow,
  ForecastScenario,
  Horizon,
  Measured,
  Product,
  ScenarioKind,
} from '@/shared/api/generated/model'
import { planMonth } from '../fixtures/calendar'
import { audit } from '../fixtures/db'
import {
  approvedMeasure,
  demandMeasure,
  eidActive,
  feasibleMeasure,
  forecastFor,
  productById,
  productionEdits,
  productionRow,
} from '../fixtures/forecasts'
import { PLAN_ID } from '../fixtures/targets'
import { world } from '../fixtures/world'
import { startJob } from '../lib/jobs'
import { guard, notFound, paginate, queryOf, simulateConflict } from '../lib/respond'
import { monthPeriod } from '@/shared/lib/dates'

const filterProducts = (q: URLSearchParams): Product[] => {
  const text = q.get('q')?.trim().toLowerCase()
  return world().products.filter(
    (p) =>
      (!q.get('category') || p.category === q.get('category')) &&
      (!text ||
        p.name.toLowerCase().includes(text) ||
        p.nameBn?.includes(text) ||
        p.sku.toLowerCase().includes(text)),
  )
}

const HORIZONS: Horizon[] = ['M1', 'M2']
const isScenario = (v: string | null): v is ScenarioKind =>
  v === 'low' || v === 'base' || v === 'high'

const ASSUMPTION: Record<ScenarioKind, { en: string; bn: string }> = {
  low: {
    en: 'Demand ends at the low end of the likely range',
    bn: 'চাহিদা সম্ভাব্য পরিসরের নিচের দিকে থাকবে',
  },
  base: { en: 'Demand follows the middle estimate', bn: 'চাহিদা মাঝামাঝি হিসাব অনুযায়ী হবে' },
  high: {
    en: 'Demand ends at the high end of the likely range',
    bn: 'চাহিদা সম্ভাব্য পরিসরের উপরের দিকে থাকবে',
  },
}

export const forecastHandlers = [
  getListProductsMockHandler(
    guard(null, ({ request }) => paginate(request, filterProducts(queryOf(request)))),
  ),
  getListForecastsMockHandler(
    guard('forecast.view', ({ request }) => {
      const q = queryOf(request)
      const rows = filterProducts(q).map((product): ForecastRow => ({
        product,
        m1: demandMeasure(product, 'M1'),
        m2: demandMeasure(product, 'M2'),
        wapeM1: forecastFor(product, 'M1').metrics.wape,
        wapeM2: forecastFor(product, 'M2').metrics.wape,
      }))
      return paginate(
        request,
        rows.filter((r) => !q.get('confidence') || r.m1.confidence === q.get('confidence')),
      )
    }),
  ),
  getRunForecastMockHandler(
    guard('production.edit', async ({ request }, user) => {
      const { reason } = await request.json()
      const job = startJob('forecast', { resultRef: { type: 'forecast', id: 'forecast' } })
      audit(user, 'forecast.run', 'job', job.jobId, { reason })
      return job
    }),
  ),
  getListForecastScenariosMockHandler(
    guard('forecast.view', () =>
      (['low', 'base', 'high'] as const).flatMap((scenario) =>
        HORIZONS.map((month): ForecastScenario => {
          let demand = 0
          let net = 0
          for (const p of world().products) {
            const row = productionRow(p, month, scenario)
            demand += row.demand.value
            net += row.netRequirement
          }
          const measure = (value: number): Measured => ({
            value,
            unit: 'cartons',
            type: 'forecast',
            period: monthPeriod(planMonth(month)),
            source: { kind: 'model', ref: 'demand-lgbm 2026.11' },
          })
          const eid = eidActive() && month === 'M2'
          const a = ASSUMPTION[scenario]
          return {
            scenario,
            month,
            demand: measure(demand),
            netRequirement: measure(net),
            assumption: eid
              ? { en: `${a.en}; includes Eid-ul-Fitr`, bn: `${a.bn}; ঈদুল ফিতর ধরা হয়েছে` }
              : a,
          }
        }),
      ),
    ),
  ),
  getGetForecastMockHandler(
    guard('forecast.view', ({ params }) => {
      const product = productById(params.productId)
      if (!product) throw notFound('Product')
      return {
        product,
        m1: forecastFor(product, 'M1'),
        m2: forecastFor(product, 'M2'),
        approvedTargets: HORIZONS.map((h) => approvedMeasure(product, h)),
        feasibleProduction: HORIZONS.map((h) =>
          feasibleMeasure(
            product,
            h,
            productionEdits.get(`${product.id}:${h}`)?.feasibleProduction,
          ),
        ),
      }
    }),
  ),
]

export const productionHandlers = [
  getGetProductionPlanMockHandler(
    guard('forecast.view', ({ request }) => {
      const requested = queryOf(request).get('scenario')
      const scenario = isScenario(requested) ? requested : 'base'
      return {
        id: 'prod-13',
        planVersionId: PLAN_ID,
        scenario,
        rows: world().products.flatMap((p) => HORIZONS.map((h) => productionRow(p, h, scenario))),
      }
    }),
  ),
  getUpdateProductionRowMockHandler(
    guard('production.edit', async ({ params, request }, user) => {
      simulateConflict()
      const { reason, ...change } = await request.json()
      const product = productById(params.productId)
      if (!product || (params.month !== 'M1' && params.month !== 'M2'))
        throw notFound('Production row')
      const key = `${product.id}:${params.month}`
      const before = productionRow(product, params.month, 'base')
      productionEdits.set(key, { ...productionEdits.get(key), ...change })
      audit(user, 'production.update', 'product', product.id, {
        reason,
        before: {
          desiredEndingInventory: before.desiredEndingInventory,
          feasibleProduction: before.feasibleProduction?.value,
        },
        after: change,
      })
      return productionRow(product, params.month, 'base')
    }),
  ),
]
