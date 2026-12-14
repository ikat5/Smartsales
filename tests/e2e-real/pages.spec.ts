import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const password = process.env.SEED_PASSWORD ?? ''

for (const role of ['manager', 'salesman'] as const) {
  test(`${role}: every page in the menu loads from the backend`, async ({ page }) => {
    test.skip(!password, 'SEED_PASSWORD is not set')
    await page.goto('/login')
    await page.locator('input[type=email]').fill(`${role}@kohinoor.demo`)
    await page.locator('input[type=password]').fill(password)
    await page.locator('button[type=submit]').click()
    const menu = page.getByRole('navigation', { name: 'Main' })
    await expect(menu.getByRole('link').first()).toBeVisible()
    const paths = await menu
      .getByRole('link')
      .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).pathname))
    const problems: string[] = []
    for (const path of paths) {
      await page.goto(path)
      await expect(page.locator('main h1').first()).toBeVisible()
      await expect(page.locator('[data-slot=skeleton]')).toHaveCount(0)
      if (await page.getByText('This could not be loaded').count())
        problems.push(`${path}: could not be loaded`)
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      for (const v of violations)
        if (v.impact === 'serious' || v.impact === 'critical')
          problems.push(`${path}: ${v.id} at ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
    }
    expect(problems).toEqual([])
  })
}
