import { Link, useNavigate } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PlanStatusPill, usePlans } from '@/entities/plan/plan'
import { useCan } from '@/entities/session/session'
import type { PlanKpis, PlanOut } from '@/shared/api/generated/backend/model'
import { Figure } from '@/shared/components/Figure'
import { FormField } from '@/shared/components/FormField'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { PlainTable } from '@/shared/table/PlainTable'
import { Button } from '@/shared/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { useComparison, useCreatePlan } from '../api'

export function PlansPage() {
  const { t } = useTranslation('plans')
  const f = useFormat()
  const can = useCan()
  const [creating, setCreating] = useState(false)
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          can('target.override') && (
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              {t('new')}
            </Button>
          )
        }
      />
      <Panel title={t('versions')} flush>
        <QueryView query={usePlans()}>
          {(plans) => (
            <PlainTable
              label={t('versions')}
              rows={plans}
              getRowId={(p) => p.id}
              columns={[
                {
                  id: 'name',
                  header: t('name'),
                  cell: (p) => (
                    <Link
                      to="/plans/$planId/approve"
                      params={{ planId: p.id }}
                      className="font-medium text-primary hover:underline"
                    >
                      {p.name}
                    </Link>
                  ),
                },
                {
                  id: 'month',
                  header: t('month'),
                  cell: (p) => f.period(monthPeriod(p.period.slice(0, 7))),
                },
                {
                  id: 'status',
                  header: t('status'),
                  cell: (p) => <PlanStatusPill status={p.status} />,
                },
                {
                  id: 'targets',
                  header: t('targets'),
                  cell: (p) => (p.hasTargets ? t('targetsReady') : t('noTargets')),
                },
                { id: 'updated', header: t('updated'), cell: (p) => f.dateTime(p.updatedAt) },
              ]}
            />
          )}
        </QueryView>
      </Panel>
      {creating && <NewPlanDialog onClose={() => setCreating(false)} />}
    </div>
  )
}

const NONE = 'none'

function NewPlanDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('plans')
  const { t: tc } = useTranslation()
  const navigate = useNavigate()
  const plans = usePlans().data ?? []
  const create = useCreatePlan()
  const [name, setName] = useState('')
  const [parent, setParent] = useState<string>(plans[0]?.id ?? NONE)
  const tooShort = name.trim().length < 3
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (tooShort) return
            create.mutate(
              { data: { name: name.trim(), parentId: parent === NONE ? null : parent } },
              {
                onSuccess: (plan) =>
                  void navigate({ to: '/plans/$planId/approve', params: { planId: plan.id } }),
              },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('newTitle')}</DialogTitle>
            <DialogDescription>{t('newHelp')}</DialogDescription>
          </DialogHeader>
          <FormField label={t('name')} error={name && tooShort ? t('nameError') : undefined}>
            {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} />}
          </FormField>
          <SelectMenu
            label={t('copyFrom')}
            value={parent}
            onChange={setParent}
            options={[
              { value: NONE, label: t('copyNone') },
              ...plans.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" disabled={tooShort || create.isPending}>
              {t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Two plan versions side by side: totals, shops, overrides, flagged salesmen. */
export function ComparePage({ planId, otherId }: { planId: string; otherId: string }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  const plans = usePlans().data ?? []
  const name = (id: string) => plans.find((p: PlanOut) => p.id === id)?.name ?? id
  const rows: { key: string; cell: (k: PlanKpis) => ReactNode }[] = [
    { key: 'totalUnits', cell: (k) => <Figure m={k.totalUnits} variant="cell" /> },
    { key: 'shops', cell: (k) => f.number(k.shopsWithTarget) },
    { key: 'overrides', cell: (k) => f.number(k.overrides) },
    { key: 'flagged', cell: (k) => f.number(k.flaggedSalesmen) },
  ]
  return (
    <div className="space-y-4">
      <PageHeader title={t('compareTitle')} description={t('compareDescription')} />
      <QueryView query={useComparison(planId, otherId)}>
        {(c) => (
          <Panel
            title={`${name(planId)} · ${name(otherId)}`}
            description={t('changedTargets', { n: f.number(c.changedTargets) })}
            flush
          >
            <PlainTable
              label={t('compareTitle')}
              rows={rows}
              getRowId={(r) => r.key}
              columns={[
                { id: 'kpi', header: '', cell: (r) => t(`kpi.${r.key as 'shops'}`) },
                { id: 'base', header: name(planId), cell: (r) => r.cell(c.base), align: 'end' },
                { id: 'other', header: name(otherId), cell: (r) => r.cell(c.other), align: 'end' },
              ]}
            />
          </Panel>
        )}
      </QueryView>
    </div>
  )
}
