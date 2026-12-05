import { expect, it } from 'vitest'
import { TOTAL_SHOPS, world } from '../fixtures/world'

it('builds a deterministic 50k sample that stands for the full shop master', () => {
  const w = world()
  expect(w.shops).toHaveLength(50_000)
  expect(w.territories).toHaveLength(60)
  expect(w.salesmen).toHaveLength(60)
  expect(w.products).toHaveLength(400)
  expect(new Set(w.products.map((p) => p.name)).size).toBeGreaterThan(100)
  expect(w.shops.reduce((n, _, i) => n + w.weight(i), 0)).toBe(TOTAL_SHOPS)

  const missing = w.shops.filter((s) => s.locationStatus === 'missing').length / w.shops.length
  expect(missing).toBeGreaterThan(0.11)
  expect(missing).toBeLessThan(0.13)
  expect(new Set(w.shops.map((s) => s.district)).size).toBe(64)

  const medians = w.territories.map((t) => t.workload.medianDayMinutes)
  expect(Math.min(...medians)).toBeGreaterThan(200)
  expect(Math.max(...medians)).toBeLessThan(700)
})
