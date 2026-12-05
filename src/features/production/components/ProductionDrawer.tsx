import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Can } from '@/entities/session/PermissionGate'
import type { ScenarioKind } from '@/shared/api/generated/model'
import { Drawer } from '@/shared/components/Drawer'
import { FormField } from '@/shared/components/FormField'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { useFormat } from '@/shared/i18n/useFormat'
import { parseWholeNumber } from '@/shared/lib/format'
import { Button, buttonVariants } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { useUpdateProductionRow } from '../api'
import { inputOf } from '../lib/net-requirement'
import type { ProductionItem } from '../model'
import { FormulaExplainer } from './FormulaExplainer'

interface ProductionDrawerProps {
  item: ProductionItem
  planId: string
  scenario: ScenarioKind
  onClose: () => void
}

export function ProductionDrawer({ item, planId, scenario, onClose }: ProductionDrawerProps) {
  const { t } = useTranslation(['production', 'common'])
  const f = useFormat()
  const [editing, setEditing] = useState(false)
  const { row, product } = item
  return (
    <Drawer
      open
      onClose={onClose}
      title={f.pick(product.name, product.nameBn)}
      description={`${product.sku} · ${f.period(row.demand.period)}`}
      footer={
        <>
          <Link
            to="/forecast"
            search={{ product: product.id }}
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('openForecast')}
          </Link>
          <Can permission="production.edit" otherwise="disable">
            <Button onClick={() => setEditing(true)}>{t('edit')}</Button>
          </Can>
        </>
      }
    >
      <section>
        <h3 className="font-semibold">{t('formula.title')}</h3>
        <p className="mb-2 text-xs text-muted-foreground">
          {t('formula.scenarioNote', { name: t(`scenario.${scenario}`) })}
        </p>
        <FormulaExplainer input={inputOf(row)} reported={row.netRequirement} unit={product.unit} />
      </section>
      <section>
        <h3 className="mb-2 font-semibold">{t('compare')}</h3>
        <div className="grid gap-5 sm:grid-cols-2">
          <NumberWithMeta {...row.demand} />
          {row.feasibleProduction && <NumberWithMeta {...row.feasibleProduction} />}
          {row.approvedSalesTarget && <NumberWithMeta {...row.approvedSalesTarget} />}
        </div>
      </section>
      {editing && <EditDialog item={item} planId={planId} onClose={() => setEditing(false)} />}
    </Drawer>
  )
}

function EditDialog({ item, planId, onClose }: Omit<ProductionDrawerProps, 'scenario'>) {
  const { t } = useTranslation(['production', 'common'])
  const f = useFormat()
  const { row, product } = item
  const [ending, setEnding] = useState(String(row.desiredEndingInventory))
  const [feasible, setFeasible] = useState(String(row.feasibleProduction?.value ?? ''))
  const update = useUpdateProductionRow()
  const desiredEndingInventory = parseWholeNumber(ending)
  const feasibleProduction = feasible.trim() ? parseWholeNumber(feasible) : undefined
  const unit = t(`common:unit.${product.unit}`)
  return (
    <ReasonDialog
      open
      onClose={onClose}
      title={t('editTitle', { name: f.pick(product.name, product.nameBn) })}
      confirmLabel={t('common:save')}
      pending={update.isPending}
      ready={desiredEndingInventory !== null && feasibleProduction !== null}
      onConfirm={(reason) => {
        if (desiredEndingInventory === null || feasibleProduction === null) return
        update.mutate(
          {
            planId,
            productId: product.id,
            month: row.month,
            data: { desiredEndingInventory, feasibleProduction, reason },
          },
          {
            onSuccess: () => {
              toast.success(t('saved'))
              onClose()
            },
          },
        )
      }}
    >
      <FormField
        label={t('ending', { unit })}
        error={desiredEndingInventory === null ? t('numberError') : undefined}
      >
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            value={ending}
            onChange={(e) => setEnding(e.target.value)}
          />
        )}
      </FormField>
      <FormField
        label={t('feasibleField', { unit })}
        error={feasibleProduction === null ? t('numberError') : undefined}
      >
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            value={feasible}
            onChange={(e) => setFeasible(e.target.value)}
          />
        )}
      </FormField>
    </ReasonDialog>
  )
}
