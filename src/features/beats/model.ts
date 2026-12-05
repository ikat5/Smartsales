import { z } from 'zod'
import { DeferredReason, type Beat, type BeatDetail } from '@/shared/api/generated/model'
import { addDays } from '@/shared/lib/dates'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const calendarSearch = z.object({
  salesman: z.string().optional().catch(undefined),
  start: isoDate.optional().catch(undefined),
})
export type CalendarSearch = z.infer<typeof calendarSearch>

export const deferredSearch = z.object({
  reason: z.enum(DeferredReason).optional().catch(undefined),
  salesman: z.string().optional().catch(undefined),
})
export type DeferredSearch = z.infer<typeof deferredSearch>

export const dayMinutes = (beat: Beat) => beat.totalTravelMinutes + beat.totalVisitMinutes

export const MAX_OPTIMIZE_DAYS = 31
export const isValidRange = (from: string, to: string) =>
  isoDate.safeParse(from).success &&
  isoDate.safeParse(to).success &&
  from <= to &&
  to < addDays(from, MAX_OPTIMIZE_DAYS)

/** Visits in order, each with its shop. A visit whose shop the API left out is still shown. */
export function stopsOf({ beat, shops }: BeatDetail) {
  const byId = new Map(shops.map((s) => [s.id, s]))
  return [...beat.visits]
    .sort((a, b) => a.seq - b.seq)
    .map((visit) => ({ visit, shop: byId.get(visit.shopId) }))
}
export type Stop = ReturnType<typeof stopsOf>[number]
