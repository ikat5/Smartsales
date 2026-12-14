import { cn } from 'cn'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

export interface PlainColumn<T> {
  id: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: 'end'
  className?: string
}

interface PlainTableProps<T> {
  label: string
  columns: readonly PlainColumn<T>[]
  rows: readonly T[]
  getRowId: (row: T) => string
  className?: string
}

/** A short list that fits on the page. Long, paged lists use DataTable. */
export function PlainTable<T>({ label, columns, rows, getRowId, className }: PlainTableProps<T>) {
  const { t } = useTranslation()
  if (rows.length === 0) {
    return <p className="p-6 text-center text-muted-foreground">{t('table.empty')}</p>
  }
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table aria-label={label} className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {columns.map((c) => (
              <th
                key={c.id}
                scope="col"
                className={cn('px-3 py-2 font-medium', c.align === 'end' && 'text-right')}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={getRowId(row)} className="hover:bg-muted/40">
              {columns.map((c) => (
                <td
                  key={c.id}
                  className={cn(
                    'px-3 py-2 align-top',
                    c.align === 'end' && 'text-right tabular-nums',
                    c.className,
                  )}
                >
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
