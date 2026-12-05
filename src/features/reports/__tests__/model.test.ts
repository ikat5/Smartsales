import { expect, it } from 'vitest'
import type { KpiSeries } from '@/shared/api/generated/model'
import { goalMet, judge } from '../model'

const row = (group: string, targetToActual: number) => ({
  group,
  targetToActual,
  shops: 10,
  lowConfidenceShare: 0,
  overrideShare: 0,
  wape: 0.1,
})

it('marks only groups outside the tolerance, furthest first', () => {
  const judged = judge({
    dimension: 'district',
    overallTargetToActual: 1.1,
    tolerance: 0.08,
    rows: [row('Dhaka', 1.12), row('Bandarban', 1.3), row('Feni', 0.95)],
  })
  expect(judged.map((r) => [r.group, r.verdict])).toEqual([
    ['Bandarban', 'harder'],
    ['Feni', 'easier'],
    ['Dhaka', 'normal'],
  ])
})

it('judges a goal by what is good for that figure', () => {
  const s = (better: KpiSeries['better'], goal?: number): KpiSeries => ({
    key: 'wape_m1',
    better,
    goal,
    points: [],
  })
  expect(goalMet(s('lower', 0.15), 0.14)).toBe(true)
  expect(goalMet(s('lower', 0.15), 0.153)).toBe(true)
  expect(goalMet(s('higher', 0.8), 0.7)).toBe(false)
  expect(goalMet(s('zero', 0), -0.05)).toBe(false)
  expect(goalMet(s('target', 0.8), 0.79)).toBe(true)
  expect(goalMet(s('lower'), 1)).toBeNull()
})
