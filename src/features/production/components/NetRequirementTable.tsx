import { CircleCheckIcon, TriangleAlertIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { StatusPill } from '@/shared/components/StatusPill'
import { TypeBadge } from '@/shared/components/TypeBadge'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { shortfall } from '../lib/net-requirement'
import type { ProductionItem } from '../model'

interface NetRequirementTableProps {
  items: readonly ProductionItem[]
  openId?: string
  onOpen: (item: ProductionItem) => void
}

export function NetRequirementTable({ items, openId, onOpen }: NetRequirementTableProps) {
  const { t } = useTranslation('production')
  const f = useFormat()
  const columns = useMemo(
    (): Column<ProductionItem>[] => [
      {
        id: 'product',
        header: t('product'),
        width: 200,
        cell: ({ product: p }) => (
          <>
            <span className="block truncate font-medium">{f.pick(p.name, p.nameBn)}</span>
            <span className="text-xs text-muted-foreground">{p.sku}</span>
          </>
        ),
      },
      {
        id: 'demand',
        header: <TypeBadge type="forecast" />,
        width: 120,
        align: 'end',
        cell: ({ row }) => <NumberWithMeta {...row.demand} variant="cell" exact />,
      },
      {
        id: 'ending',
        header: `+ ${t('formula.ending')}`,
        width: 120,
        align: 'end',
        cell: ({ row }) => f.number(row.desiredEndingInventory),
      },
      {
        id: 'opening',
        header: `− ${t('formula.opening')}`,
        width: 120,
        align: 'end',
        cell: ({ row }) => f.number(row.usableOpeningInventory),
      },
      {
        id: 'receipts',
        header: `− ${t('formula.receipts')}`,
        width: 110,
        align: 'end',
        cell: ({ row }) => f.number(row.confirmedReceipts),
      },
      {
        id: 'net',
        header: `= ${t('net')}`,
        width: 110,
        align: 'end',
        cell: ({ row }) => <strong>{f.number(row.netRequirement)}</strong>,
      },
      {
        id: 'feasible',
        header: <TypeBadge type="feasible_production" />,
        width: 150,
        align: 'end',
        cell: ({ row }) =>
          row.feasibleProduction ? (
            <NumberWithMeta {...row.feasibleProduction} variant="cell" />
          ) : (
            '–'
          ),
      },
      {
        id: 'cover',
        header: t('cover'),
        width: 150,
        cell: ({ row }) => {
          const missing = shortfall(row)
          if (row.netRequirement === 0)
            return <span className="text-muted-foreground">{t('nothingToMake')}</span>
          if (missing === undefined)
            return <span className="text-muted-foreground">{t('unknown')}</span>
          if (missing > 0)
            return (
              <StatusPill tone="warning">
                <TriangleAlertIcon aria-hidden className="size-3.5" />
                {t('short', { n: f.number(missing) })}
              </StatusPill>
            )
          return (
            <span className="inline-flex items-center gap-1 text-success">
              <CircleCheckIcon aria-hidden className="size-4" />
              {t('covered')}
            </span>
          )
        },
      },
    ],
    [t, f],
  )
  return (
    <DataTable
      label={t('title')}
      columns={columns}
      source={localRows(items)}
      getRowId={({ product }) => product.id}
      rowName={({ product }) => f.pick(product.name, product.nameBn)}
      onOpenRow={onOpen}
      activeRowId={openId}
      rowHeight={48}
      className="min-h-80 flex-1"
      empty={<p className="p-8 text-center text-muted-foreground">{t('empty')}</p>}
    />
  )
}
