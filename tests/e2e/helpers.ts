import { expect, type Page } from '@playwright/test'

export type DemoRole = 'owner' | 'manager' | 'planner' | 'salesman' | 'admin' | 'auditor'

export async function signIn(page: Page, role: DemoRole, scenario?: string) {
  await page.goto(scenario ? `/login?scenario=${scenario}` : '/login')
  await page.locator('input[type=email]').fill(`${role}@demo.bd`)
  await page.locator('input[type=password]').fill('demo1234')
  await page.locator('button[type=submit]').click()
  await expect(page).not.toHaveURL(/\/login/)
  // Pages behind the menu read the real API, which CI does not run: the menu is what signing in shows.
  await expect(
    page
      .getByRole('navigation', { name: 'Main' })
      .or(page.getByRole('heading', { level: 1 }))
      .first(),
  ).toBeVisible()
}
