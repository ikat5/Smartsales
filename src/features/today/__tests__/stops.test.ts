import { expect, it } from 'vitest'
import type { TodayView } from '@/shared/api/generated/model'
import { monthElapsed, stopsOf } from '../lib/stops'

const visit = (seq: number, shopId: string) => ({
  seq,
  shopId,
  arrive: '09:00',
  depart: '09:10',
  travelMinutesFromPrev: 5,
  visitMinutes: 10,
})

it('orders stops and keeps one whose shop details did not arrive', () => {
  const view = {
    beat: { visits: [visit(2, 'b'), visit(1, 'a')] },
    shops: [{ id: 'a', name: 'A' }],
    targets: [{ shopId: 'a', target: { value: 5 } }],
  } as unknown as TodayView
  expect(stopsOf(view).map((s) => [s.visit.seq, s.shop?.name, s.target?.value])).toEqual([
    [1, 'A', 5],
    [2, undefined, undefined],
  ])
  expect(stopsOf({ ...view, beat: undefined })).toEqual([])
})

it('measures how much of the month is gone', () => {
  expect(monthElapsed('2026-12-31')).toBe(1)
  expect(monthElapsed('2027-02-14')).toBe(0.5)
})
