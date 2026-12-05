import type { LedgerStep } from '@/shared/api/generated/model'

export interface LedgerBar {
  step: LedgerStep
  /** Value before and after this step. Totals start at zero. */
  from: number
  to: number
  kind: 'total' | 'up' | 'down' | 'flat'
}

const isTotal = (s: LedgerStep) => s.kind === 'raw_estimate' || s.kind === 'final'

export function waterfall(steps: readonly LedgerStep[]): LedgerBar[] {
  return steps.map((step) => {
    if (isTotal(step)) return { step, from: 0, to: step.value, kind: 'total' }
    return {
      step,
      from: step.value - step.delta,
      to: step.value,
      kind: step.delta > 0 ? 'up' : step.delta < 0 ? 'down' : 'flat',
    }
  })
}

const TOLERANCE = 0.5

/** A ledger explains a target only if every step continues the one before and the last equals the target shown. */
export function ledgerAddsUp(steps: readonly LedgerStep[], target: number): boolean {
  let running = 0
  for (const step of steps) {
    running += step.delta
    if (Math.abs(running - step.value) > TOLERANCE) return false
  }
  return steps.length > 0 && Math.abs(running - target) <= TOLERANCE
}
