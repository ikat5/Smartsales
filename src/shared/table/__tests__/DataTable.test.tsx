import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { renderApp } from '@/test-utils'
import { DataTable, type Column } from '../DataTable'
import { localRows } from '../usePagedRows'

interface Row {
  id: string
  name: string
  value: number
}

const rows: Row[] = Array.from({ length: 50_000 }, (_, i) => ({
  id: `r${i}`,
  name: `Shop ${i}`,
  value: i,
}))
const columns: Column<Row>[] = [
  { id: 'name', header: 'Name', cell: (r) => r.name, width: 200, sortKey: 'name' },
  { id: 'value', header: 'Value', cell: (r) => r.value, width: 100, align: 'end' },
]

it('renders only a window of 50,000 rows and reports the full count', async () => {
  // jsdom has no layout; give the scroller a size so the virtualizer has a window.
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  const onOpen = vi.fn()
  const onSort = vi.fn()
  await renderApp(
    <DataTable
      label="Shops"
      columns={columns}
      source={localRows(rows)}
      getRowId={(r) => r.id}
      rowName={(r) => r.name}
      onOpenRow={onOpen}
      onSort={onSort}
      sort="-name"
    />,
  )
  const table = screen.getByRole('table', { name: 'Shops' })
  expect(table).toHaveAttribute('aria-rowcount', '50001')
  const rendered = within(table).getAllByRole('row').length
  expect(rendered).toBeGreaterThan(5)
  expect(rendered).toBeLessThan(60)

  await userEvent.click(screen.getByRole('button', { name: 'Open Shop 1' }))
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(rows[1])

  expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute(
    'aria-sort',
    'descending',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Sort by Name' }))
  expect(onSort).toHaveBeenCalledWith('name')
})
