import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useProducts } from '@/entities/product/product'
import type { Product } from '@/shared/api/generated/model'
import { SearchFilter } from '@/shared/components/FilterBar'
import { FormField } from '@/shared/components/FormField'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { useUpdateProduct } from '../api'
import { LEAD_TIME, PACK_SIZE, wholeNumberIn, type Range } from '../model'
import { SectionIntro } from './SectionIntro'

export function ProductsSection() {
  const { t } = useTranslation('settings')
  const f = useFormat()
  const { products } = useProducts()
  const [q, setQ] = useState<string>()
  const [editing, setEditing] = useState<Product>()
  const text = q?.toLowerCase()
  const visible = text
    ? products.filter((p) => [p.name, p.nameBn, p.sku].some((s) => s?.toLowerCase().includes(text)))
    : products
  const columns = useMemo(
    (): Column<Product>[] => [
      {
        id: 'name',
        header: t('products.name'),
        width: 260,
        cell: (p) => (
          <>
            <span className="block truncate font-medium">{f.pick(p.name, p.nameBn)}</span>
            <span className="text-xs text-muted-foreground">{p.sku}</span>
          </>
        ),
      },
      { id: 'category', header: t('products.category'), width: 160, cell: (p) => p.category },
      {
        id: 'packSize',
        header: t('products.packSize'),
        width: 130,
        align: 'end',
        cell: (p) => f.number(p.packSize),
      },
      {
        id: 'leadTime',
        header: t('products.leadTime'),
        width: 130,
        align: 'end',
        cell: (p) => (p.leadTimeDays === undefined ? '–' : f.number(p.leadTimeDays)),
      },
    ],
    [t, f],
  )
  return (
    <>
      <SectionIntro
        action={<SearchFilter label={t('products.search')} value={q} onChange={setQ} />}
      >
        {t('products.help')}
      </SectionIntro>
      <DataTable
        label={t('section.products')}
        columns={columns}
        source={localRows(visible)}
        getRowId={(p) => p.id}
        rowName={(p) => f.pick(p.name, p.nameBn)}
        onOpenRow={setEditing}
        className="min-h-80 flex-1"
        empty={<p className="p-8 text-center text-muted-foreground">{t('products.empty')}</p>}
      />
      {editing && <EditProduct product={editing} onClose={() => setEditing(undefined)} />}
    </>
  )
}

function EditProduct({ product, onClose }: { product: Product; onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const f = useFormat()
  const [pack, setPack] = useState(String(product.packSize))
  const [lead, setLead] = useState(String(product.leadTimeDays ?? ''))
  const update = useUpdateProduct()
  const packSize = wholeNumberIn(pack, PACK_SIZE)
  const leadTimeDays = lead.trim() ? wholeNumberIn(lead, LEAD_TIME) : undefined
  const error = ([min, max]: Range) =>
    t('products.numberError', { min: f.number(min), max: f.number(max) })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (packSize === null || leadTimeDays === null) return
            update.mutate(
              { id: product.id, data: { packSize, leadTimeDays } },
              {
                onSuccess: () => {
                  toast.success(t('products.saved'))
                  onClose()
                },
              },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {t('products.editTitle', { name: f.pick(product.name, product.nameBn) })}
            </DialogTitle>
          </DialogHeader>
          <FormField
            label={t('products.packSize')}
            error={packSize === null ? error(PACK_SIZE) : undefined}
          >
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={pack}
                onChange={(e) => setPack(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            label={t('products.leadTime')}
            error={leadTimeDays === null ? error(LEAD_TIME) : undefined}
          >
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={lead}
                onChange={(e) => setLead(e.target.value)}
              />
            )}
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button
              type="submit"
              disabled={packSize === null || leadTimeDays === null || update.isPending}
            >
              {t('common:save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
