import { expect, type Page } from '@playwright/test'

export type DemoRole = 'owner' | 'manager' | 'planner' | 'salesman' | 'admin' | 'auditor'

export async function signIn(page: Page, role: DemoRole, scenario?: string) {
  await page.goto(scenario ? `/login?scenario=${scenario}` : '/login')
  await page.locator('input[type=email]').fill(`${role}@demo.bd`)
  await page.locator('input[type=password]').fill('demo1234')
  await page.locator('button[type=submit]').click()
  await expect(page).not.toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
