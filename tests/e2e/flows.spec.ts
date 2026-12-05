import { expect, test, type Page } from '@playwright/test'
import { signIn } from './helpers'

// The demo backend lives in the page, so a flow moves through links: a reload would start it afresh.
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click()
const title = (page: Page, name: string | RegExp) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

for (const [role, home, hidden] of [
  ['owner', 'Overview', null],
  ['manager', 'Overview', 'Settings'],
  ['planner', 'Overview', 'Audit log'],
  ['admin', 'Uploads', 'Monthly targets'],
  ['auditor', 'Overview', 'Exports'],
  ['salesman', 'Today', 'Plan versions'],
] as const) {
  test(`${role} signs in and sees only their own menu`, async ({ page }) => {
    await signIn(page, role)
    if (role === 'owner') await page.getByRole('button', { name: /Demo Distributors/ }).click()
    await title(page, home)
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

const shopsCsv = [
  'code,name,type,district,lat,lng',
  'N1,New Dhaka Store,grocery,Dhaka,23.78,90.41',
  'N2,=HYPERLINK("http://bad.example"),pharmacy,Dhaka,23.79,90.40',
].join('\n')

test('upload, check, review and import a file', async ({ page }) => {
  await signIn(page, 'manager')
  await nav(page, 'Uploads')
  await page.getByRole('button', { name: 'Next' }).click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'new_shops.csv', mimeType: 'text/csv', buffer: Buffer.from(shopsCsv) })
  await page.getByRole('button', { name: 'Upload and check' }).click()
  await expect(page.getByText('Looks like a formula').first()).toBeVisible({ timeout: 30_000 })
  // The formula is shown as the text it is, never as a link.
  await expect(page.getByRole('link', { name: /HYPERLINK|bad\.example/ })).toHaveCount(0)
  await page.getByRole('button', { name: /^Import 2/ }).click()
  await expect(page.getByText(/new_shops\.csv/).first()).toBeVisible()
  await expect(page.getByRole('row', { name: /new_shops\.csv.*Imported/ })).toBeVisible({
    timeout: 30_000,
  })
})

test('a file without the needed columns cannot be uploaded', async ({ page }) => {
  await signIn(page, 'manager')
  await nav(page, 'Uploads')
  await page.getByRole('button', { name: 'Next' }).click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2') })
  await expect(page.getByText('Add the missing columns')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upload and check' })).toBeDisabled()
})

test('build routes and cancel the job', async ({ page }) => {
  await signIn(page, 'manager')
  await nav(page, 'Route calendar')
  await page.getByRole('button', { name: 'Plan routes again' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click()
  // Starting a job opens the tray.
  const tray = page.getByRole('dialog', { name: /^Background jobs/ })
  await tray.getByRole('button', { name: 'Cancel job' }).click()
  await expect(tray.getByText('Cancelled', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(tray.getByText('Nothing was changed.')).toBeVisible()
})

test('a fallback result carries a warning', async ({ page }) => {
  await signIn(page, 'manager', 'job_fallback')
  await nav(page, 'Route calendar')
  await page.getByRole('button', { name: 'Plan routes again' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click()
  await expect(page.getByText(/so a simpler method was used/).first()).toBeVisible({
    timeout: 45_000,
  })
})

test('change a target with a reason and find it in the audit log', async ({ page }) => {
  const reason = 'A new market opened next door this month'
  await signIn(page, 'manager')
  await nav(page, 'Monthly targets')
  await page
    .getByRole('button', { name: /^Open New Star General Store/ })
    .first()
    .click()
  const drawer = page.getByRole('dialog')
  await drawer.getByRole('button', { name: 'Change target' }).click()
  const form = page.getByRole('dialog', { name: /^Change the target/ })
  // Saving without a reason must not work.
  await form.getByLabel('New target (units)').fill('৬০')
  await form.getByRole('button', { name: 'Save change' }).click()
  await expect(form.getByText('Choose the kind of reason.')).toBeVisible()
  await form.getByLabel('Kind of reason').click()
  await page.getByRole('option', { name: 'Local knowledge' }).click()
  await form.getByLabel('Explain the change').fill(reason)
  await form.getByRole('button', { name: 'Save change' }).click()
  await expect(page.getByText('Target changed. The reason is in the audit log.')).toBeVisible()
  await drawer.getByRole('link', { name: 'See all changes' }).click()
  await title(page, 'Audit log')
  await expect(page.getByText(reason)).toBeVisible()
  await expect(page.getByText('Changed a target').first()).toBeVisible()
})

test('approve, publish and restore a plan', async ({ page }) => {
  await signIn(page, 'manager')
  await nav(page, 'Plan versions')
  // Nothing can be published before someone approves it.
  await expect(page.getByRole('button', { name: /^Publish/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Review v13' }).click()
  const approve = page.getByRole('button', { name: 'Approve', exact: true })
  await expect(approve).toBeDisabled()
  const points = page.getByRole('checkbox')
  await expect(points).toHaveCount(5)
  for (const point of await points.all()) await point.click()
  await page.getByLabel('Comment').fill('Checked with the field team')
  await approve.click()
  await expect(page.getByText('This version is approved but not live yet.')).toBeVisible()

  await nav(page, 'Plan versions')
  await page.getByRole('button', { name: 'Publish v13' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('v13 is live.')).toBeVisible()
  await expect(page.getByRole('row', { name: /v13 .*Live/ })).toBeVisible()

  await page.getByRole('button', { name: 'Restore v12' }).click()
  const dialog = page.getByRole('dialog', { name: 'Restore v12?' })
  await dialog.getByRole('textbox').fill('January plan has wrong targets')
  await dialog.getByRole('button', { name: 'Restore' }).click()
  // Restoring makes a new draft; the live plan stays until that draft is approved.
  await expect(page.getByRole('row', { name: /v15 .*Draft/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /v13 .*Live/ })).toBeVisible()
})

test('a change made by someone else in the meantime is never overwritten', async ({ page }) => {
  await signIn(page, 'manager', 'plan_conflict_409')
  await nav(page, 'Plan versions')
  await page.getByRole('button', { name: 'Send for approval: v14' }).click()
  await expect(page.getByText('This changed while you were working')).toBeVisible()
})

test('a salesman cannot open another territory or company pages', async ({ page }) => {
  await signIn(page, 'salesman')
  for (const path of [
    '/territories/ter-1',
    '/beats/sm-1/2026-12-06',
    '/plans',
    '/reports/kpis',
    '/settings/users',
  ]) {
    await page.goto(path)
    await expect(page.getByText('You do not have access to this page')).toBeVisible()
  }
})

test('switch to Bangla with Bangla digits and back', async ({ page }) => {
  await signIn(page, 'manager')
  await expect(page.getByRole('paragraph').getByText('৳17 crore')).toBeVisible()
  await page.getByRole('button', { name: /বাংলা/ }).click()
  await title(page, 'সারসংক্ষেপ')
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn')
  await expect(page.getByRole('paragraph').getByText('৳১৭ কোটি')).toBeVisible()
  // Digits are a separate choice: many people read Bangla text with Latin digits.
  await page.getByRole('button', { name: /123/ }).click()
  await expect(page.getByRole('paragraph').getByText('৳17 কোটি')).toBeVisible()
  await page.getByRole('button', { name: /English/ }).click()
  await title(page, 'Overview')
})

test('saved data stays readable when the connection drops', async ({ page }) => {
  await signIn(page, 'salesman')
  await expect(page.getByRole('heading', { name: 'Route' })).toBeVisible()
  // Let the cache reach IndexedDB before the connection goes.
  await page.waitForTimeout(3000)
  await page.goto('/me/today?scenario=offline')
  await expect(page.getByText(/Showing data saved earlier/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Route' })).toBeVisible()
})

test('a list of tens of thousands of rows keeps the page small', async ({ page }) => {
  await signIn(page, 'manager')
  await nav(page, 'Monthly targets')
  const table = page.getByRole('table', { name: /targets/i })
  await expect(table.getByRole('button', { name: /^Open/ }).first()).toBeVisible()
  expect(Number(await table.getAttribute('aria-rowcount'))).toBeGreaterThan(40_000)
  expect(await table.getByRole('row').count()).toBeLessThan(60)
})
