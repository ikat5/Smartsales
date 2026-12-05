import { screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { LedgerStep } from '@/shared/api/generated/model'
import { renderApp } from '@/test-utils'
import { DecisionLedger } from '../components/DecisionLedger'

const at = '2026-12-06T02:10:00+06:00'
const steps: LedgerStep[] = [
  {
    kind: 'raw_estimate',
    delta: 50,
    value: 50,
    note: 'From similar shops',
    noteBn: 'একই রকম দোকান থেকে',
    at,
  },
  {
    kind: 'manual_override',
    delta: -8,
    value: 42,
    note: 'Changed',
    at,
    actor: { id: 'u1', name: 'Nusrat Jahan' },
    reason: 'Shop closes for repairs',
  },
  { kind: 'final', delta: 0, value: 42, note: 'Shown in the plan', at },
]

it('shows every step with its effect, result, person and reason', async () => {
  await renderApp(<DecisionLedger steps={steps} target={42} />)
  const rows = screen.getAllByRole('row')
  expect(rows).toHaveLength(4)
  const change = within(rows[2]!)
  expect(change.getByText(/^[-−]8$/)).toBeInTheDocument()
  expect(change.getByText('42')).toBeInTheDocument()
  expect(change.getByText(/Nusrat Jahan/)).toBeInTheDocument()
  expect(change.getByText('Shop closes for repairs')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('warns when the steps do not lead to the target', async () => {
  await renderApp(<DecisionLedger steps={steps} target={45} />)
  expect(screen.getByRole('alert')).toHaveTextContent('do not add up')
})

it('uses the Bangla notes', async () => {
  await renderApp(<DecisionLedger steps={steps} target={42} />, 'bn')
  expect(screen.getByText('একই রকম দোকান থেকে')).toBeInTheDocument()
  expect(screen.getAllByText('৪২').length).toBeGreaterThan(0)
})
