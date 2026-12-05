import type { Measured, Shop, TodayView, Visit } from '@/shared/api/generated/model'

export interface TodayStop {
  visit: Visit
  shop?: Shop
  target?: Measured
}

export function stopsOf({ beat, shops, targets }: TodayView): TodayStop[] {
  const shop = new Map(shops.map((s) => [s.id, s]))
  const target = new Map(targets.map((t) => [t.shopId, t.target]))
  return [...(beat?.visits ?? [])]
    .sort((a, b) => a.seq - b.seq)
    .map((visit) => ({ visit, shop: shop.get(visit.shopId), target: target.get(visit.shopId) }))
}

/** Share of the month that has passed, counting today. */
export function monthElapsed(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  return day / new Date(Date.UTC(year, month, 0)).getUTCDate()
}
