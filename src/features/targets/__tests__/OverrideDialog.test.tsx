import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { shopTargetRow } from '@/mocks/fixtures/targets'
import { renderApp } from '@/test-utils'
import { OverrideDialog } from '../components/OverrideDialog'

const { target } = shopTargetRow(0, '2027-01')
const current = target.final.value

async function open() {
  const onSave = vi.fn()
  await renderApp(
    <OverrideDialog
      target={target}
      name="Test Store"
      pending={false}
      onClose={vi.fn()}
      onSave={onSave}
    />,
  )
  const user = userEvent.setup()
  return {
    user,
    onSave,
    value: screen.getByLabelText('New target (units)'),
    reason: screen.getByLabelText('Explain the change'),
    save: screen.getByRole('button', { name: 'Save change' }),
  }
}

it('does not save without a number, a kind of reason and an explanation', async () => {
  const { user, onSave, reason, save } = await open()
  await user.type(reason, 'too short')
  await user.click(save)
  expect(await screen.findByText('Enter a whole number, 0 or more.')).toBeInTheDocument()
  expect(screen.getByText('Choose the kind of reason.')).toBeInTheDocument()
  expect(screen.getByText('Explain the change in at least 10 characters.')).toBeInTheDocument()
  expect(onSave).not.toHaveBeenCalled()
})

it('saves the number, the kind and the trimmed explanation, with Bangla digits too', async () => {
  const { user, onSave, value, reason, save } = await open()
  await user.type(value, '৫২')
  await user.click(screen.getByRole('combobox', { name: 'Kind of reason' }))
  await user.click(await screen.findByRole('option', { name: 'Promotion' }))
  await user.type(reason, '  New display rack this month  ')
  await user.click(save)
  await vi.waitFor(() => expect(onSave).toHaveBeenCalled())
  expect(onSave.mock.calls[0]?.[0]).toEqual({
    value: 52,
    reasonCode: 'promotion',
    reason: 'New display rack this month',
  })
})

it('warns about a large change and refuses an unchanged value', async () => {
  const { user, value, save } = await open()
  await user.type(value, String(current * 3))
  expect(screen.getByText(/away from the suggestion/)).toBeInTheDocument()
  await user.clear(value)
  await user.type(value, String(current))
  await user.click(save)
  expect(await screen.findByText('This is already the target.')).toBeInTheDocument()
})
