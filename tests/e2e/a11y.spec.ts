import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './helpers'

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
