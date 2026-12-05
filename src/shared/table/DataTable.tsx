import {
  columnSizingFeature,
  createColumnHelper,
  tableFeatures,
  useTable,
  type ColumnDef,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from 'cn'
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormat } from '@/shared/i18n/useFormat'
import { Checkbox } from '@/shared/ui/checkbox'
import { Skeleton } from '@/shared/ui/skeleton'
import type { RowSource } from './usePagedRows'

const features = tableFeatures({ columnSizingFeature })
type Features = typeof features

export interface Column<T> {
  id: string
  header: ReactNode
  /** Plain text of the header, when the header is not a string. Used to name the sort button. */
  headerText?: string
  cell: (row: T) => ReactNode
  width: number
  align?: 'end'
  /** Server sort field. The column becomes sortable. */
  sortKey?: string
}

interface DataTableProps<T> {
  label: string
  columns: readonly Column<T>[]
  source: RowSource<T>
  getRowId: (row: T) => string
  rowName: (row: T) => string
  onOpenRow?: (row: T) => void
  activeRowId?: string
  /** "value" ascending, "-value" descending. */
  sort?: string
  onSort?: (sort: string | undefined) => void
  selection?: { ids: ReadonlySet<string>; onToggle: (row: T, selected: boolean) => void }
  rowHeight?: number
  className?: string
  empty?: ReactNode
}

const OVERSCAN = 8

export function DataTable<T extends object>({
  label,
  columns,
  source,
  getRowId,
  rowName,
  onOpenRow,
  activeRowId,
  sort,
  onSort,
  selection,
  rowHeight = 44,
  className,
  empty,
}: DataTableProps<T>) {
  const { t } = useTranslation()
  const f = useFormat()
  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: source.total,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: OVERSCAN,
  })
  const items = virtualizer.getVirtualItems()
  const first = items[0]?.index ?? 0
  const last = items.at(-1)?.index ?? 0
  const { onRangeChange } = source
  useEffect(() => onRangeChange?.(first, last), [onRangeChange, first, last])

  const definitions = useMemo(() => {
    const helper = createColumnHelper<Features, T>()
    return columns.map((c) => helper.display({ id: c.id, size: c.width }) as ColumnDef<Features, T>)
  }, [columns])
  // Only the rows in the window reach the table model; sorting and filtering happen on the server.
  const loaded = items.flatMap((i) => {
    const row = source.getRow(i.index)
    return row ? [{ index: i.index, row }] : []
  })
  const data = loaded.map((l) => l.row)
  const table = useTable({ features, columns: definitions, data, getRowId: (row) => getRowId(row) })
  const modelRow = new Map(loaded.map((l, i) => [l.index, table.getRowModel().rows[i]]))
  const byId = new Map(columns.map((c) => [c.id, c]))
  const total = table.getAllLeafColumns().reduce((n, c) => n + c.getSize(), selection ? 40 : 0)
  const padTop = items[0]?.start ?? 0
  const padBottom = virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0)
  const span = columns.length + (selection ? 1 : 0)

  if (source.total === 0) {
    return (
      <div className={cn('rounded-md border bg-card', className)}>
        {empty ?? <p className="p-8 text-center text-muted-foreground">{t('table.empty')}</p>}
      </div>
    )
  }

  return (
    <div
      className={cn('flex min-h-0 flex-col overflow-hidden rounded-md border bg-card', className)}
    >
      {/* The region takes focus so keyboard users can scroll it. */}
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <table
          aria-label={label}
          aria-rowcount={source.total + 1}
          className="w-full table-fixed border-separate border-spacing-0"
          style={{ minWidth: total }}
        >
          <colgroup>
            {selection && <col style={{ width: 40 }} />}
            {table.getAllLeafColumns().map((c) => (
              <col key={c.id} style={{ width: `${(c.getSize() / total) * 100}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr aria-rowindex={1}>
              {selection && (
                <th className="sticky top-0 z-10 border-b bg-muted" aria-label={t('menu')} />
              )}
              {columns.map((c) => (
                <HeaderCell key={c.id} column={c} sort={sort} onSort={onSort} />
              ))}
            </tr>
          </thead>
          <tbody>
            {padTop > 0 && (
              <tr aria-hidden>
                <td colSpan={span} style={{ height: padTop }} />
              </tr>
            )}
            {items.map((item) => {
              const row = modelRow.get(item.index)
              if (!row) {
                return (
                  <tr key={item.key} aria-rowindex={item.index + 2} style={{ height: rowHeight }}>
                    <td colSpan={span} className="border-b px-3">
                      <Skeleton className="h-4 w-full" />
                    </td>
                  </tr>
                )
              }
              const name = rowName(row.original)
              return (
                <tr
                  key={item.key}
                  aria-rowindex={item.index + 2}
                  style={{ height: rowHeight }}
                  className={cn(
                    onOpenRow && 'cursor-pointer hover:bg-muted/60',
                    row.id === activeRowId && 'bg-accent',
                  )}
                  onClick={onOpenRow && (() => onOpenRow(row.original))}
                >
                  {selection && (
                    <td className="border-b px-3" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        aria-label={t('table.selectRow', { name })}
                        checked={selection.ids.has(row.id)}
                        onCheckedChange={(checked) => selection.onToggle(row.original, checked)}
                      />
                    </td>
                  )}
                  {row.getAllCells().map((cell, i) => {
                    const column = byId.get(cell.column.id)
                    const content = column?.cell(row.original)
                    return (
                      <td
                        key={cell.id}
                        className={cn(
                          'overflow-hidden border-b px-3 py-1 text-ellipsis',
                          column?.align === 'end' && 'text-right',
                        )}
                      >
                        {i === 0 && onOpenRow ? (
                          <button
                            type="button"
                            aria-label={t('table.openRow', { name })}
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenRow(row.original)
                            }}
                            className="block w-full min-w-0 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {content}
                          </button>
                        ) : (
                          content
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {padBottom > 0 && (
              <tr aria-hidden>
                <td colSpan={span} style={{ height: padBottom }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">
        {t('rows', { n: f.number(source.total) })}
      </p>
    </div>
  )
}

interface HeaderCellProps<T> {
  column: Column<T>
  sort: string | undefined
  onSort: ((sort: string | undefined) => void) | undefined
}

function HeaderCell<T>({ column, sort, onSort }: HeaderCellProps<T>) {
  const { t } = useTranslation()
  const { sortKey, header, align } = column
  const state =
    sortKey && sort === sortKey
      ? 'ascending'
      : sortKey && sort === `-${sortKey}`
        ? 'descending'
        : 'none'
  const Icon =
    state === 'ascending'
      ? ArrowUpIcon
      : state === 'descending'
        ? ArrowDownIcon
        : ChevronsUpDownIcon
  const name = column.headerText ?? (typeof header === 'string' ? header : column.id)
  return (
    <th
      scope="col"
      aria-sort={sortKey ? state : undefined}
      className={cn(
        'sticky top-0 z-10 border-b bg-muted px-3 py-2 text-left text-xs font-medium',
        align === 'end' && 'text-right',
      )}
    >
      {sortKey && onSort ? (
        <button
          type="button"
          aria-label={t('table.sortBy', { column: name })}
          onClick={() =>
            onSort(state === 'none' ? `-${sortKey}` : state === 'descending' ? sortKey : undefined)
          }
          className={cn(
            'inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
            align === 'end' && 'flex-row-reverse',
          )}
        >
          {header}
          <Icon aria-hidden className="size-3.5 shrink-0 opacity-70" />
        </button>
      ) : (
        header
      )}
    </th>
  )
}
