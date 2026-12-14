import { Link } from '@tanstack/react-router'
import { CheckCircle2Icon, CircleAlertIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useCan } from '@/entities/session/session'
import type { PlanOut } from '@/shared/api/generated/backend/model'
import { Figure } from '@/shared/components/Figure'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { Button } from '@/shared/ui/button'
import { useAllocate, useApprovals, useChecklist, usePlan, usePlanKpis, usePlanSteps } from '../api'
import { MIN_REASON, STEP_PERMISSION, STEPS, type PlanStep } from '../model'
import { PlanStatusPill } from '@/entities/plan/plan'

export function PlanPage({ planId }: { planId: string }) {
  const { t } = useTranslation('plans')
  return (
    <QueryView query={usePlan(planId)}>
      {(plan) => (
        <div className="space-y-4">
          <PageHeader
            title={plan.name}
            description={t('planDescription')}
            actions={<PlanActions plan={plan} />}
          />
          <PlanFacts plan={plan} />
          {plan.hasTargets && <Kpis planId={plan.id} />}
          <div className="grid gap-4 lg:grid-cols-2">
            <Checklist planId={plan.id} />
            <History planId={plan.id} />
          </div>
        </div>
      )}
    </QueryView>
  )
}

function PlanFacts({ plan }: { plan: PlanOut }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <PlanStatusPill status={plan.status} />
      <span>
        {t('month')}: {f.period(monthPeriod(plan.period.slice(0, 7)))}
      </span>
      <span>
        {t('updated')}: {f.dateTime(plan.updatedAt)}
      </span>
      {!plan.hasTargets && <span>{t('noTargets')}</span>}
    </p>
  )
}

function Kpis({ planId }: { planId: string }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <QueryView query={usePlanKpis(planId)}>
      {(k) => (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard title={t('kpi.totalUnits')}>
            <Figure m={k.totalUnits} />
          </KpiCard>
          <KpiCard title={t('kpi.shops')}>
            <p className="text-2xl font-semibold tabular-nums">{f.number(k.shopsWithTarget)}</p>
          </KpiCard>
          <KpiCard title={t('kpi.overrides')}>
            <p className="text-2xl font-semibold tabular-nums">{f.number(k.overrides)}</p>
          </KpiCard>
          <KpiCard title={t('kpi.flagged')} footer={<FairnessLink />}>
            <p className="text-2xl font-semibold tabular-nums">{f.number(k.flaggedSalesmen)}</p>
          </KpiCard>
        </div>
      )}
    </QueryView>
  )
}

function FairnessLink() {
  const { t } = useTranslation('plans')
  return (
    <Link to="/reports/fairness" className="text-sm text-primary hover:underline">
      {t('seeFairness')}
    </Link>
  )
}

function Checklist({ planId }: { planId: string }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <Panel title={t('checklist.title')} description={t('checklist.description')}>
      <QueryView query={useChecklist(planId)}>
        {(items) => (
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.key} className="flex items-start gap-2">
                {item.ok ? (
                  <CheckCircle2Icon aria-hidden className="mt-0.5 size-4 text-success" />
                ) : (
                  <CircleAlertIcon aria-hidden className="mt-0.5 size-4 text-warning" />
                )}
                <span>
                  {t(`checklist.${item.key}`, { n: f.number(item.count) })}
                  <span className="sr-only">
                    {item.ok ? t('checklist.ok') : t('checklist.check')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Panel>
  )
}

function History({ planId }: { planId: string }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <Panel title={t('history.title')}>
      <QueryView query={useApprovals(planId)}>
        {(steps) =>
          steps.length === 0 ? (
            <p className="text-muted-foreground">{t('history.empty')}</p>
          ) : (
            <ol className="space-y-3">
              {steps.map((s) => (
                <li key={s.id} className="border-l-2 pl-3">
                  <p className="font-medium">
                    {t(`history.action.${s.action as 'submit'}`, { defaultValue: s.action })}
                    {s.toStatus && (
                      <span className="ml-2">
                        <PlanStatusPill status={s.toStatus} />
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.actorName} · {s.actorRole} · {f.dateTime(s.at)}
                  </p>
                  {s.reason && <p className="mt-1 text-sm">{s.reason}</p>}
                </li>
              ))}
            </ol>
          )
        }
      </QueryView>
    </Panel>
  )
}

function PlanActions({ plan }: { plan: PlanOut }) {
  const { t } = useTranslation('plans')
  const can = useCan()
  const steps = usePlanSteps()
  const allocate = useAllocate()
  const [step, setStep] = useState<PlanStep | null>(null)
  const allowed = [...(STEPS[plan.status] ?? []), 'restore' as const].filter((s) =>
    can(STEP_PERMISSION[s]),
  )
  const run = (reason: string) => {
    if (!step) return
    steps[step].mutate(
      { planId: plan.id, data: { reason } },
      {
        onSuccess: () => {
          toast.success(t(`done.${step}`))
          setStep(null)
        },
      },
    )
  }
  return (
    <>
      {plan.status === 'draft' && can('target.override') && (
        <Button
          variant="outline"
          disabled={allocate.isPending}
          onClick={() => allocate.mutate({ planId: plan.id })}
        >
          {t('allocate')}
        </Button>
      )}
      {plan.parentId && (
        <Link
          to="/plans/$planId/compare/$otherId"
          params={{ planId: plan.id, otherId: plan.parentId }}
          className="text-sm text-primary hover:underline"
        >
          {t('compareParent')}
        </Link>
      )}
      {allowed.map((s) => (
        <Button
          key={s}
          variant={s === 'reject' || s === 'restore' ? 'outline' : 'default'}
          onClick={() => setStep(s)}
        >
          {t(`step.${s}`)}
        </Button>
      ))}
      <ReasonDialog
        open={step !== null}
        onClose={() => setStep(null)}
        title={step ? t(`step.${step}`) : ''}
        description={step ? t(`stepHelp.${step}`) : undefined}
        confirmLabel={step ? t(`step.${step}`) : ''}
        pending={step ? steps[step].isPending : false}
        minLength={MIN_REASON}
        onConfirm={run}
      />
    </>
  )
}
