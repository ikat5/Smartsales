import { expect, it } from 'vitest'
import { compareKpis } from '../lib/kpis'

it('judges a change by what is good for that figure and ignores figures missing on one side', () => {
  const before = {
    totalTargetUnits: 100,
    deferredVisits: 50,
    acceptanceRate: 0.5,
    travelMinutesPerDay: 90,
    workloadSpread: 0.2,
  }
  const after = {
    totalTargetUnits: 120,
    deferredVisits: 40,
    acceptanceRate: 0.4,
    travelMinutesPerDay: 90,
  }
  expect(compareKpis(before, after).map((k) => [k.key, k.verdict])).toEqual([
    ['totalTargetUnits', null],
    ['travelMinutesPerDay', null],
    ['deferredVisits', 'better'],
    ['acceptanceRate', 'worse'],
  ])
})
