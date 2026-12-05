import type {
  Confidence,
  LedgerStep,
  Measured,
  Ref,
  ReviewStatus,
  Shop,
  Target,
  TargetFlag,
  TargetRow,
} from '@/shared/api/generated/model'
import { monthPeriod } from '@/shared/lib/dates'
import { normal, rand } from '../lib/random'
import { scenarioIs } from '../scenarios'
import { businessDate, lastMonth, planMonth } from './calendar'
import { world } from './world'

export const PLAN_ID = 'plan-13'

export interface Override {
  value: number
  reason: string
  actor: Ref
  at: string
}
/** Keyed by target id. Holds changes made during the session. */
export const overrides = new Map<string, Override>()
export const accepted = new Set<string>()
export const versions = new Map<string, number>()

export interface ShopCore {
  raw: number
  uncertainty: number
  aggregate: number
  cap: number
  final: number
  historical: number | undefined
  actual: number
  confidence: Confidence
  flags: TargetFlag[]
  status: ReviewStatus
  similar: number
}

const IMPORTANCE = { A: 180, B: 90, C: 45 }
const TYPE = { wholesale: 3, grocery: 1, general: 0.9, pharmacy: 0.6, other: 0.5 }

export const targetId = (level: 'shop' | 'sm' | 'ter', n: number, month: string) =>
  `tgt-${level}-${n}-${month.replace('-', '')}`

function computeCore(shop: Shop, i: number, month: string): ShopCore {
  const second = month === planMonth('M2')
  const season = second ? (scenarioIs('eid_in_m2') ? 1.24 : 0.97) : 1
  const isExample = i === 0
  const raw = isExample
    ? 50
    : Math.max(
        4,
        Math.round(
          IMPORTANCE[shop.importance] *
            TYPE[shop.type] *
            (shop.urbanRural === 'urban' ? 1.2 : 0.9) *
            Math.exp(normal(i, 40) * 0.25) *
            season,
        ),
      )
  const c = rand(i, 41)
  const lowRate = scenarioIs('low_confidence_shop') ? 0.45 : 0.12
  const confidence: Confidence =
    isExample || c < lowRate ? 'low' : c < lowRate + 0.28 ? 'medium' : 'high'
  const uncertainty = -Math.round(raw * { high: 0.02, medium: 0.05, low: 0.1 }[confidence])
  const territory = Number((shop.territoryId ?? 'ter-1').slice(4))
  const aggregate = Math.round((raw + uncertainty) * (0.02 + rand(territory, 42) * 0.07))
  const capped = !isExample && rand(i, 43) < 0.07
  const cap = capped ? -Math.max(1, Math.round((raw + uncertainty + aggregate) * 0.08)) : 0
  const recommended = raw + uncertainty + aggregate + cap
  const noHistory = !isExample && rand(i, 44) < 0.05
  const id = targetId('shop', i + 1, month)
  const override = overrides.get(id)
  const flags: TargetFlag[] = []
  if (confidence === 'low') flags.push('few_similar_shops')
  if (noHistory) flags.push('missing_history')
  if (capped) flags.push('capped')
  if (scenarioIs('infeasible_territory') && shop.territoryId === 'ter-1') flags.push('infeasible')
  if (override) flags.push('overridden')
  const acceptedHere =
    accepted.has(id) || (!isExample && confidence !== 'low' && rand(i, 46) < 0.55)
  return {
    raw,
    uncertainty,
    aggregate,
    cap,
    final: override?.value ?? recommended,
    historical: noHistory ? undefined : Math.round(raw * (0.88 + rand(i, 47) * 0.2)),
    actual: Math.round(raw * (0.75 + rand(i, 48) * 0.33)),
    confidence,
    flags,
    status: override ? 'overridden' : acceptedHere ? 'accepted' : 'pending',
    similar:
      confidence === 'low'
        ? 2 + Math.floor(rand(i, 49) * 5)
        : confidence === 'medium'
          ? 9 + Math.floor(rand(i, 49) * 20)
          : 40 + Math.floor(rand(i, 49) * 200),
  }
}

const coreCache = new Map<string, ShopCore[]>()

export function cores(month: string): ShopCore[] {
  let list = coreCache.get(month)
  if (!list) {
    list = world().shops.map((s, i) => computeCore(s, i, month))
    coreCache.set(month, list)
  }
  return list
}

export function touchTarget(i: number, month: string) {
  const shop = world().shops[i]
  if (shop) cores(month)[i] = computeCore(shop, i, month)
  revision++
}

let revision = 0
export const targetRevision = () => revision
export function bumpTargets() {
  coreCache.clear()
  revision++
}

const SPREAD: Record<Confidence, number> = { high: 0.1, medium: 0.2, low: 0.38 }

export const measuredTarget = (
  value: number,
  month: string,
  confidence?: Confidence,
): Measured => ({
  value,
  unit: 'units',
  type: 'approved_target',
  period: monthPeriod(month),
  source: { kind: 'model', ref: 'target-policy v4.2', runId: 'run-2026-12-05' },
  ...(confidence && {
    confidence,
    range: {
      p10: Math.round(value * (1 - SPREAD[confidence])),
      p50: value,
      p90: Math.round(value * (1 + SPREAD[confidence])),
    },
  }),
})

const SIZE_EN = { A: 'Large', B: 'Medium', C: 'Small' }
const SIZE_BN = { A: 'বড়', B: 'মাঝারি', C: 'ছোট' }
const TYPE_EN = {
  grocery: 'grocery shop',
  pharmacy: 'pharmacy',
  wholesale: 'wholesale shop',
  general: 'general shop',
  other: 'small outlet',
}
const TYPE_BN = {
  grocery: 'মুদি দোকান',
  pharmacy: 'ফার্মেসি',
  wholesale: 'পাইকারি দোকান',
  general: 'ভ্যারাইটিজ দোকান',
  other: 'ছোট দোকান',
}
const CONF_EN: Record<Confidence, string> = {
  high: 'high confidence because many similar shops support it',
  medium: 'medium confidence because sales at this shop vary from month to month',
  low: 'low confidence because of few similar shops',
}
const CONF_BN: Record<Confidence, string> = {
  high: 'একই ধরনের অনেক দোকানের তথ্য থাকায় নির্ভরযোগ্যতা বেশি',
  medium: 'মাসভেদে বিক্রি ওঠানামা করায় নির্ভরযোগ্যতা মাঝারি',
  low: 'একই ধরনের দোকান কম থাকায় নির্ভরযোগ্যতা কম',
}
const bnDigits = (n: number) => new Intl.NumberFormat('bn-BD').format(n)

function reasonCard(shop: Shop, core: ShopCore): Target['reasonCard'] {
  const example = shop.id === 'shop-1'
  const size = example ? 'B' : shop.importance
  const type = example ? 'grocery' : shop.type
  const busy = shop.urbanRural === 'urban'
  const capEn = core.cap ? 'limited by the monthly growth cap; ' : ''
  const capBn = core.cap ? 'মাসিক বৃদ্ধির সীমার কারণে কিছুটা কমানো হয়েছে। ' : ''
  return {
    en: `${SIZE_EN[size]} ${TYPE_EN[type]} in a ${busy ? 'busy' : 'rural'} area; estimated historical-policy target about ${core.raw} units; adjusted to the approved plan; ${capEn}${CONF_EN[core.confidence]}.`,
    bn: `${busy ? 'ব্যস্ত' : 'গ্রামীণ'} এলাকার ${SIZE_BN[size]} ${TYPE_BN[type]}। আগের নীতি অনুযায়ী আনুমানিক টার্গেট প্রায় ${bnDigits(core.raw)} ইউনিট। অনুমোদিত পরিকল্পনার সঙ্গে সমন্বয় করা হয়েছে। ${capBn}${CONF_BN[core.confidence]}।`,
  }
}

function ledger(core: ShopCore, override: Override | undefined): LedgerStep[] {
  const at = `${businessDate()}T02:10:00+06:00`
  const steps: LedgerStep[] = []
  let value = 0
  const add = (
    kind: LedgerStep['kind'],
    delta: number,
    note: string,
    noteBn: string,
    extra?: Partial<LedgerStep>,
  ) => {
    value += delta
    steps.push({ kind, value, delta, note, noteBn, at, ...extra })
  }
  add(
    'raw_estimate',
    core.raw,
    'Estimate from past targets of similar shops',
    'একই ধরনের দোকানের আগের টার্গেট থেকে হিসাব',
  )
  add(
    'uncertainty',
    core.uncertainty,
    'Lowered because the estimate is uncertain',
    'হিসাবে অনিশ্চয়তা থাকায় কমানো হয়েছে',
  )
  add(
    'aggregate_adjustment',
    core.aggregate,
    'Scaled so shops add up to the territory plan',
    'এলাকার মোট পরিকল্পনার সঙ্গে মেলাতে সমন্বয়',
  )
  if (core.cap)
    add(
      'capacity_policy_cap',
      core.cap,
      'Limited by the monthly growth cap',
      'মাসিক বৃদ্ধির সীমা অনুযায়ী কমানো হয়েছে',
    )
  if (override) {
    add(
      'manual_override',
      override.value - value,
      'Changed by a person',
      'একজন ব্যবহারকারী পরিবর্তন করেছেন',
      {
        actor: override.actor,
        reason: override.reason,
        at: override.at,
      },
    )
  }
  steps.push({
    kind: 'final',
    value,
    delta: 0,
    note: 'Target shown in the plan',
    noteBn: 'পরিকল্পনায় দেখানো টার্গেট',
    at: override?.at ?? at,
  })
  return steps
}

function shap(shop: Shop, core: ShopCore, i: number): Target['shap'] {
  const part = (feature: string, label: string, labelBn: string, share: number) => ({
    feature,
    label,
    labelBn,
    contribution: Math.round(core.raw * share),
  })
  return [
    part(
      'importance',
      'Shop importance',
      'দোকানের গুরুত্ব',
      { A: 0.31, B: 0.08, C: -0.17 }[shop.importance],
    ),
    part(
      'footfall',
      shop.urbanRural === 'urban' ? 'Busy area' : 'Rural area',
      shop.urbanRural === 'urban' ? 'ব্যস্ত এলাকা' : 'গ্রামীণ এলাকা',
      shop.urbanRural === 'urban' ? 0.14 : -0.09,
    ),
    part('type', 'Shop type', 'দোকানের ধরন', (rand(i, 60) - 0.4) * 0.3),
    part(
      'recent_sales',
      'Sales in the last 3 months',
      'গত ৩ মাসের বিক্রি',
      (rand(i, 61) - 0.45) * 0.4,
    ),
    part('visits', 'Visits per month', 'মাসিক ভিজিট', (rand(i, 62) - 0.5) * 0.12),
  ]
}

export function shopTargetRow(i: number, month: string): TargetRow {
  const w = world()
  const shop = w.shops[i]
  const core = cores(month)[i]
  if (!shop || !core) throw new Error(`No shop target ${i}`)
  const id = targetId('shop', i + 1, month)
  const territory = w.territories.find((t) => t.id === shop.territoryId)
  const salesman = w.salesmen.find((s) => s.id === territory?.salesmanId)
  const period = monthPeriod(month)
  const override = overrides.get(id)
  return {
    name: shop.name,
    nameBn: shop.nameBn,
    code: shop.code,
    ...(territory && { territory: { id: territory.id, name: territory.name } }),
    ...(salesman && { salesman: { id: salesman.id, name: salesman.name } }),
    similarShops: core.similar,
    target: {
      id,
      planVersionId: PLAN_ID,
      level: 'shop',
      shopId: shop.id,
      ...(salesman && { salesmanId: salesman.id }),
      period,
      final: override
        ? {
            ...measuredTarget(core.final, month),
            source: { kind: 'manual', ref: override.actor.name },
          }
        : measuredTarget(core.final, month, core.confidence),
      ...(core.historical !== undefined && {
        historical: {
          value: core.historical,
          unit: 'units',
          type: 'historical_target',
          period: lastMonth(),
          source: { kind: 'erp', ref: 'ERP targets' },
        },
      }),
      actualLastPeriod: {
        value: core.actual,
        unit: 'units',
        type: 'actual_sales',
        period: lastMonth(),
        source: { kind: 'upload', ref: 'sales_nov.csv' },
      },
      ledger: ledger(core, override),
      reasonCard: reasonCard(shop, core),
      shap: shap(shop, core, i),
      confidence: core.confidence,
      flags: core.flags,
      reviewStatus: core.status,
      version: versions.get(id) ?? 1,
    },
  }
}

export interface Sums {
  final: number
  raw: number
  historical: number
  actual: number
  low: number
  pending: number
}

let sumCache: { key: string; byTerritory: Map<string, Sums> } | undefined

export function sumsByTerritory(month: string): Map<string, Sums> {
  const key = `${month}:${revision}`
  if (sumCache?.key === key) return sumCache.byTerritory
  const byTerritory = new Map<string, Sums>()
  const list = cores(month)
  world().shops.forEach((shop, i) => {
    const core = list[i]
    if (!core || !shop.territoryId) return
    const s = byTerritory.get(shop.territoryId) ?? {
      final: 0,
      raw: 0,
      historical: 0,
      actual: 0,
      low: 0,
      pending: 0,
    }
    s.final += core.final
    s.raw += core.raw
    s.historical += core.historical ?? core.raw
    s.actual += core.actual
    if (core.confidence === 'low') s.low++
    if (core.status === 'pending') s.pending++
    byTerritory.set(shop.territoryId, s)
  })
  sumCache = { key, byTerritory }
  return byTerritory
}

export function aggregateRow(
  level: 'salesman' | 'territory',
  territoryIndex: number,
  month: string,
): TargetRow | undefined {
  const w = world()
  const territory = w.territories[territoryIndex]
  if (!territory) return undefined
  const s = sumsByTerritory(month).get(territory.id)
  const salesman = w.salesmen.find((x) => x.id === territory.salesmanId)
  if (!s || (level === 'salesman' && !salesman)) return undefined
  const share = s.low / Math.max(1, territory.shopCount)
  const confidence: Confidence = share > 0.3 ? 'low' : share > 0.13 ? 'medium' : 'high'
  const id = targetId(level === 'salesman' ? 'sm' : 'ter', territoryIndex + 1, month)
  const at = `${businessDate()}T02:10:00+06:00`
  return {
    name: level === 'salesman' ? (salesman?.name ?? '') : territory.name,
    code: level === 'salesman' ? (salesman?.code ?? '') : territory.id.toUpperCase(),
    territory: { id: territory.id, name: territory.name },
    ...(salesman && { salesman: { id: salesman.id, name: salesman.name } }),
    target: {
      id,
      planVersionId: PLAN_ID,
      level,
      ...(salesman && { salesmanId: salesman.id }),
      period: monthPeriod(month),
      final: measuredTarget(s.final, month, confidence),
      historical: {
        value: s.historical,
        unit: 'units',
        type: 'historical_target',
        period: lastMonth(),
        source: { kind: 'erp', ref: 'ERP targets' },
      },
      actualLastPeriod: {
        value: s.actual,
        unit: 'units',
        type: 'actual_sales',
        period: lastMonth(),
        source: { kind: 'upload', ref: 'sales_nov.csv' },
      },
      ledger: [
        {
          kind: 'raw_estimate',
          value: s.raw,
          delta: s.raw,
          note: 'Sum of shop estimates',
          noteBn: 'দোকানগুলোর হিসাবের যোগফল',
          at,
        },
        {
          kind: 'aggregate_adjustment',
          value: s.final,
          delta: s.final - s.raw,
          note: 'Sum of the adjustments made at shop level',
          noteBn: 'দোকান পর্যায়ের সব সমন্বয়ের যোগফল',
          at,
        },
        {
          kind: 'final',
          value: s.final,
          delta: 0,
          note: 'Target shown in the plan',
          noteBn: 'পরিকল্পনায় দেখানো টার্গেট',
          at,
        },
      ],
      reasonCard: {
        en: `Sum of ${territory.shopCount} shop targets in ${territory.name}. Change it by changing shop targets.`,
        bn: `${territory.name} এলাকার ${bnDigits(territory.shopCount)}টি দোকানের টার্গেটের যোগফল। বদলাতে হলে দোকানের টার্গেট পরিবর্তন করুন।`,
      },
      confidence,
      flags: [],
      reviewStatus: s.pending > 0 ? 'pending' : 'accepted',
      version: 1,
    },
  }
}
