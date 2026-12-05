import type {
  Forecast,
  ForecastMetrics,
  ForecastPoint,
  Horizon,
  Measured,
  Product,
  ProductionPlanRow,
  ScenarioKind,
} from '@/shared/api/generated/model'
import { addMonths, monthPeriod } from '@/shared/lib/dates'
import { normal, rand } from '../lib/random'
import { scenarioIs } from '../scenarios'
import { businessDate, holidays, planMonth } from './calendar'
import { world } from './world'

/** Share of a normal year sold in each calendar month, January first. */
const SEASON = [0.95, 0.97, 1.08, 1.12, 1.05, 1, 0.98, 0.97, 0.99, 1.03, 1.02, 1.0]
const EID_LIFT = 0.28

const productIndex = (p: Product) => Number(p.id.slice(4))
const baseVolume = (p: Product) =>
  Math.round(400 * Math.exp(normal(productIndex(p), 70) * 0.8) + 120)

function trueDemand(p: Product, month: string): number {
  const i = productIndex(p)
  const m = Number(month.slice(5)) - 1
  const eid = month === '2027-03' || month === '2026-03' ? 1 + EID_LIFT : 1
  return (
    baseVolume(p) *
    (SEASON[m] ?? 1) *
    eid *
    (1 + normal(i * 97 + m + Number(month.slice(0, 4)), 71) * (0.06 + rand(i, 72) * 0.12))
  )
}

function pointFor(p: Product, month: string, horizon: Horizon, isPast: boolean): ForecastPoint {
  const i = productIndex(p)
  const m = Number(month.slice(5))
  const noise = 0.06 + rand(i, 72) * 0.12
  const width = (horizon === 'M1' ? 1.28 : 1.7) * noise
  const actual = trueDemand(p, month)
  const eid = month === '2027-03' ? 1 + EID_LIFT : 1
  const error =
    normal(i * 13 + m, horizon === 'M1' ? 73 : 74) * noise * (horizon === 'M1' ? 0.75 : 1.1)
  const p50 = isPast ? actual * (1 + error + 0.015) : baseVolume(p) * (SEASON[m - 1] ?? 1) * eid
  return {
    period: monthPeriod(month),
    p10: Math.round(p50 * (1 - width)),
    p50: Math.round(p50),
    p90: Math.round(p50 * (1 + width)),
    ...(isPast && { actual: Math.round(actual) }),
  }
}

function score(points: ForecastPoint[]): ForecastMetrics {
  const past = points.flatMap((p) => (p.actual === undefined ? [] : [{ ...p, actual: p.actual }]))
  const sumActual = past.reduce((n, p) => n + p.actual, 0)
  const absError = past.reduce((n, p) => n + Math.abs(p.p50 - p.actual), 0)
  return {
    mae: absError / past.length,
    wape: absError / sumActual,
    bias: past.reduce((n, p) => n + p.p50 - p.actual, 0) / sumActual,
    intervalCoverage:
      past.filter((p) => p.p10 <= p.actual && p.actual <= p.p90).length / past.length,
  }
}

const forecastCache = new Map<string, Forecast>()

export function forecastFor(p: Product, horizon: Horizon): Forecast {
  const key = `${p.id}:${horizon}`
  let f = forecastCache.get(key)
  if (!f) {
    const current = businessDate().slice(0, 7)
    const points = Array.from({ length: 12 }, (_, k) =>
      pointFor(p, addMonths(current, k - 12), horizon, true),
    )
    points.push(pointFor(p, planMonth(horizon), horizon, false))
    const { start, end } = monthPeriod(planMonth(horizon))
    f = {
      id: `fc-${p.id}-${horizon}`,
      productId: p.id,
      horizon,
      points,
      holidayEffects: holidays
        .filter((h) => h.start <= end && h.end >= start)
        .map((h) => ({
          name: h.name,
          nameBn: h.nameBn,
          period: { start: h.start, end: h.end, grain: 'day' },
          effectPct: h.name.startsWith('Eid') ? Math.round(EID_LIFT * 100) : h.tentative ? 3 : -2,
        })),
      metrics: score(points),
      modelVersion: 'demand-lgbm 2026.11',
    }
    forecastCache.set(key, f)
  }
  return f
}

export const futurePoint = (f: Forecast): ForecastPoint => {
  const last = f.points.at(-1)
  if (!last) throw new Error('Forecast without points')
  return last
}

export function demandMeasure(
  p: Product,
  horizon: Horizon,
  scenario: ScenarioKind = 'base',
): Measured {
  const f = forecastFor(p, horizon)
  const { p10, p50, p90, period } = futurePoint(f)
  return {
    value: scenario === 'low' ? p10 : scenario === 'high' ? p90 : p50,
    unit: p.unit,
    type: 'forecast',
    period,
    source: { kind: 'model', ref: f.modelVersion, runId: 'run-2026-12-05' },
    range: { p10, p50, p90 },
    confidence: f.metrics.wape < 0.1 ? 'high' : f.metrics.wape < 0.15 ? 'medium' : 'low',
  }
}

export function approvedMeasure(p: Product, horizon: Horizon): Measured {
  const base = demandMeasure(p, horizon)
  return {
    value: Math.round(
      base.value * (1.02 + rand(productIndex(p), horizon === 'M1' ? 80 : 81) * 0.08),
    ),
    unit: p.unit,
    type: 'approved_target',
    period: base.period,
    source: { kind: 'manual', ref: 'Plan v12' },
  }
}

export function feasibleMeasure(p: Product, horizon: Horizon, value?: number): Measured {
  const base = demandMeasure(p, horizon)
  const limit = 0.86 + rand(productIndex(p), horizon === 'M1' ? 82 : 83) * 0.3
  return {
    value: value ?? Math.round(base.value * limit),
    unit: p.unit,
    type: 'feasible_production',
    period: base.period,
    source:
      value === undefined
        ? { kind: 'erp', ref: 'Factory capacity' }
        : { kind: 'manual', ref: 'Planner' },
  }
}

export interface ProductionEdit {
  desiredEndingInventory?: number
  feasibleProduction?: number
}
export const productionEdits = new Map<string, ProductionEdit>()

export function productionRow(
  p: Product,
  month: Horizon,
  scenario: ScenarioKind,
): ProductionPlanRow {
  const i = productIndex(p)
  const salt = month === 'M1' ? 0 : 10
  const edit = productionEdits.get(`${p.id}:${month}`)
  const base = demandMeasure(p, month).value
  const demand = demandMeasure(p, month, scenario)
  const desiredEndingInventory = edit?.desiredEndingInventory ?? Math.round(base * 0.25)
  const usableOpeningInventory = Math.round(
    base * rand(i, 90 + salt) * (rand(i, 91 + salt) < 0.08 ? 1.8 : 0.5),
  )
  const confirmedReceipts = rand(i, 92 + salt) < 0.3 ? Math.round(base * 0.15) : 0
  return {
    productId: p.id,
    month,
    demand,
    desiredEndingInventory,
    usableOpeningInventory,
    confirmedReceipts,
    netRequirement: Math.max(
      0,
      demand.value + desiredEndingInventory - usableOpeningInventory - confirmedReceipts,
    ),
    feasibleProduction: feasibleMeasure(p, month, edit?.feasibleProduction),
    approvedSalesTarget: approvedMeasure(p, month),
  }
}

export const productById = (id: string) => world().products.find((p) => p.id === id)
export const eidActive = () => scenarioIs('eid_in_m2')
