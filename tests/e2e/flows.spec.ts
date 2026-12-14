import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

// CI has no backend, so only signing in and the menu are checked here.
// Pages that read the API are checked by `pnpm test:e2e:real` against a running backend.
for (const [role, hidden] of [
  ['owner', null],
  ['manager', 'Settings'],
  ['planner', 'Audit log'],
  ['admin', 'Monthly targets'],
  ['auditor', 'Exports'],
  ['salesman', 'Plan versions'],
] as const) {
  test(`${role} signs in and sees only their own menu`, async ({ page }) => {
    await signIn(page, role)
    if (role === 'owner') await page.getByRole('button', { name: /Demo Distributors/ }).click()
    const menu = page.getByRole('navigation', { name: 'Main' })
    await expect(menu.getByRole('link').first()).toBeVisible()
    if (hidden) await expect(menu.getByRole('link', { name: hidden, exact: true })).toHaveCount(0)
  })
}

test('a wrong password is explained and lets nobody in', async ({ page }) => {
  await page.goto('/login')
  await page.locator('input[type=email]').fill('manager@demo.bd')
  await page.locator('input[type=password]').fill('wrong-password')
  await page.locator('button[type=submit]').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})
