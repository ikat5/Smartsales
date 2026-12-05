import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

const main = { name: 'Main' }

test('an export leaves personal data out unless a reason is given', async ({ page }) => {
  await signIn(page, 'manager')
  await page.getByRole('navigation', main).getByRole('link', { name: 'Exports' }).click()
  await page.getByRole('checkbox', { name: 'Names of salesmen and users' }).click()
  await page.getByRole('button', { name: 'Prepare export' }).click()
  await expect(page.getByLabel('Why do you need this extra data?')).toHaveAttribute(
    'aria-invalid',
    'true',
  )

  await page.getByRole('checkbox', { name: 'Names of salesmen and users' }).click()
  await page.getByRole('button', { name: 'Prepare export' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download Shop targets' }).click({ timeout: 40_000 })
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv.split('\n').length).toBeGreaterThan(100)
  expect(csv.split('\n')[0]).not.toMatch(/salesman_name|lat|lng/i)
})

test('an admin invites a user, changes a rule and adds a holiday', async ({ page }) => {
  await signIn(page, 'admin')
  await page.getByRole('navigation', main).getByRole('link', { name: 'Settings' }).click()

  await page.getByRole('button', { name: 'Invite user' }).click()
  const invite = page.getByRole('dialog', { name: 'Invite a user' })
  await invite.getByLabel('Name', { exact: true }).fill('Rina Begum')
  await invite.getByLabel('Email').fill('rina@demo.bd')
  await invite.getByRole('checkbox', { name: 'Salesman' }).click()
  await invite.getByRole('button', { name: 'Send invitation' }).click()
  await expect(invite.getByText('A salesman may only see chosen territories.')).toBeVisible()
  await invite.getByRole('radio', { name: 'Only chosen territories' }).click()
  await invite.getByRole('checkbox', { name: 'Bagerhat' }).click()
  await invite.getByRole('button', { name: 'Send invitation' }).click()
  await expect(page.getByRole('row', { name: /Rina Begum.*Salesman.*1 territory/ })).toBeVisible()

  await page.getByRole('link', { name: 'Planning rules' }).click()
  const visits = page.getByLabel('Most visits in a day')
  await visits.fill('500')
  await expect(page.getByRole('button', { name: 'Save rules' })).toBeDisabled()
  await visits.fill('৩০')
  await page.getByRole('button', { name: 'Save rules' }).click()
  await expect(page.getByText(/^Rules saved/)).toBeVisible()
  await expect(visits).toHaveValue('30')

  await page.getByRole('link', { name: 'Holidays' }).click()
  await page.getByRole('button', { name: 'Add holiday' }).click()
  const holiday = page.getByRole('dialog', { name: 'Add a holiday' })
  await holiday.getByLabel('Name in English').fill('Factory day')
  await holiday.getByLabel('Name in Bangla').fill('কারখানা দিবস')
  await holiday.getByLabel('First day').fill('2027-02-03')
  await holiday.getByRole('button', { name: 'Add holiday' }).click()
  await expect(page.getByText('Factory day')).toBeVisible()
  await page.getByRole('button', { name: 'Remove Factory day' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Factory day', { exact: true })).toHaveCount(0)
})

test('locking a territory needs a reason', async ({ page }) => {
  await signIn(page, 'manager')
  await page.goto('/territories/ter-1')
  await page.getByRole('button', { name: 'Lock', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('Agreed with the distributor')
  await dialog.getByRole('button', { name: /^Lock/ }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible()
})
