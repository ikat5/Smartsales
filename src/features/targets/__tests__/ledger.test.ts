import { describe, expect, it } from 'vitest'
import type { LedgerStep, LedgerStepKind } from '@/shared/api/generated/model'
import { shopTargetRow } from '@/mocks/fixtures/targets'
import { ledgerAddsUp, waterfall } from '../lib/ledger'

const step = (kind: LedgerStepKind, delta: number, value: number): LedgerStep => ({
  kind,
  delta,
  value,
  note: '',
  at: '2026-12-06T02:10:00+06:00',
})
// The worked example in the product spec: 50 estimated, 45 in the end.
const steps = [
  step('raw_estimate', 50, 50),
  step('uncertainty', -5, 45),
  step('aggregate_adjustment', 3, 48),
  step('capacity_policy_cap', -3, 45),
  step('final', 0, 45),
]

describe('waterfall', () => {
  it('lets each bar start where the one before ended, and totals start at zero', () => {
    expect(waterfall(steps).map(({ from, to, kind }) => [from, to, kind])).toEqual([
      [0, 50, 'total'],
      [50, 45, 'down'],
      [45, 48, 'up'],
      [48, 45, 'down'],
      [0, 45, 'total'],
    ])
  })
})

describe('ledgerAddsUp', () => {
  it('accepts a ledger that leads to the target', () => {
    expect(ledgerAddsUp(steps, 45)).toBe(true)
  })
  it.each([
    ['another final value', steps, 46],
    [
      'a step that does not continue the one before',
      [steps[0]!, step('uncertainty', -5, 44), step('final', 0, 45)],
      45,
    ],
    ['no steps', [], 45],
  ])('rejects %s', (_name, list, target) => {
    expect(ledgerAddsUp(list, target)).toBe(false)
  })
  it('holds for the demo data', () => {
    for (let i = 0; i < 500; i++) {
      const { target } = shopTargetRow(i, '2027-01')
      expect(ledgerAddsUp(target.ledger, target.final.value), target.id).toBe(true)
    }
  })
})
