import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signIn, type DemoRole } from './helpers'

const PAGES: Record<string, string[]> = {
  manager: [
    '/',
    '/data/uploads',
    '/data/uploads/upl-3',
    '/data/coverage',
    '/data/manual-queue',
    '/territories',
    '/territories/ter-1',
    '/beats/calendar',
    '/beats/workload',
    '/beats/deferred',
    '/beats/sm-1/2026-12-06',
    '/targets',
    '/targets/reconciliation',
    '/forecast',
    '/forecast/production',
    '/forecast/scenarios',
    '/plans',
    '/plans/plan-13/approve',
    '/plans/plan-12/compare/plan-13',
    '/reports/fairness',
    '/reports/kpis',
    '/audit',
    '/jobs',
    '/exports',
  ],
  admin: ['users', 'roles', 'territories', 'products', 'constraints', 'holidays'].map(
    (s) => `/settings/${s}`,
  ),
  salesman: ['/me/today', '/targets', '/reports/kpis'],
}

async function check(page: Page, path: string) {
  await page.goto(path)
  await expect(page.locator('main h1, main h2').first()).toBeVisible()
  // Skeletons and progress placeholders are not what people read.
  await expect(page.locator('[data-slot=skeleton]')).toHaveCount(0)
  await expect(page.getByText('This could not be loaded')).toHaveCount(0)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${path}: ${v.id} at ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

test('no serious accessibility problems before signing in', async ({ page }) => {
  expect(await check(page, '/login')).toEqual([])
  await signIn(page, 'owner')
  await expect(page).toHaveURL(/select-tenant/)
  expect(await check(page, page.url())).toEqual([])
})

for (const theme of ['light', 'dark'] as const) {
  for (const [role, paths] of Object.entries(PAGES)) {
    test(`no serious accessibility problems: ${role}, ${theme}`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript((value) => {
        localStorage.setItem(
          'smartsales.prefs',
          JSON.stringify({
            state: { theme: value, digits: 'latn', sidebarCollapsed: false },
            version: 0,
          }),
        )
      }, theme)
      await signIn(page, role as DemoRole)
      const problems: string[] = []
      for (const path of paths) problems.push(...(await check(page, path)))
      expect(problems).toEqual([])
    })
  }
}
