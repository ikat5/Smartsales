import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { productionRow } from '@/mocks/fixtures/forecasts'
import { world } from '@/mocks/fixtures/world'
import { renderApp } from '@/test-utils'
import { FormulaExplainer } from '../components/FormulaExplainer'
import { inputOf, netRequirement, shortfall } from '../lib/net-requirement'

const input = {
  demand: 1000,
  desiredEndingInventory: 250,
  usableOpeningInventory: 400,
  confirmedReceipts: 100,
}

describe('netRequirement', () => {
  it('is demand plus the stock to keep, minus usable stock and confirmed receipts', () => {
    expect(netRequirement(input)).toBe(750)
  })
  it('is never below zero', () => {
    expect(netRequirement({ ...input, usableOpeningInventory: 5000 })).toBe(0)
  })
  it('matches the demo API in every scenario, and a shortfall is never negative', () => {
    for (const product of world().products.slice(0, 50)) {
      for (const scenario of ['low', 'base', 'high'] as const) {
        const row = productionRow(product, 'M1', scenario)
        expect(netRequirement(inputOf(row))).toBe(row.netRequirement)
        expect(shortfall(row)).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('FormulaExplainer', () => {
  it('shows the sum without a warning when the server agrees', async () => {
    await renderApp(<FormulaExplainer input={input} reported={750} unit="cartons" />)
    expect(screen.getByRole('row', { name: /Net requirement/ })).toHaveTextContent('750')
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('warns when the server reports another number', async () => {
    await renderApp(<FormulaExplainer input={input} reported={900} unit="cartons" />)
    expect(screen.getByRole('alert')).toHaveTextContent('900')
  })
})
