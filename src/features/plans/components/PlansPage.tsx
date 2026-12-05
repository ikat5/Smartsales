import { Link } from '@tanstack/react-router'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlans } from '@/entities/plan/plan'
import { Can } from '@/entities/session/PermissionGate'
import type { PlanVersion } from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button, buttonVariants } from '@/shared/ui/button'
import { PLAN_TONE } from '../model'
import { formatKpi } from './KpiCompare'
import { NewPlanDialog } from './NewPlanDialog'
import { PlanActions } from './PlanActions'

const STEPS = ['draft', 'pending_approval', 'approved', 'published'] as const
const SHOWN = ['totalTargetUnits', 'medianDayMinutes', 'deferredVisits'] as const

export function PlansPage() {
  const { t } = useTranslation(['plans', 'common'])
  const query = usePlans()
  const [creating, setCreating] = useState(false)
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Can permission="target.override">
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              {t('new')}
            </Button>
          </Can>
        }
      />
      <ol
        aria-label={t('steps.label')}
        className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1"
      >
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />}
            <StatusPill tone={PLAN_TONE[s]}>{t(`common:planStatus.${s}`)}</StatusPill>
            <span className="text-xs text-muted-foreground">{t(`steps.${s}`)}</span>
          </li>
        ))}
      </ol>
      <QueryView query={query}>
        {(plans) => (
          <>
            <PlanTable plans={plans} />
            {creating && <NewPlanDialog plans={plans} onClose={() => setCreating(false)} />}
          </>
        )}
      </QueryView>
    </>
  )
}

function PlanTable({ plans }: { plans: readonly PlanVersion[] }) {
  const { t } = useTranslation(['plans', 'common'])
  const f = useFormat()
  const live = plans.find((p) => p.status === 'published')
  const th = 'px-3 py-2 text-left text-xs font-medium'
  return (
    <div
      role="region"
      aria-label={t('title')}
      tabIndex={0}
      className="overflow-x-auto rounded-md border bg-card"
    >
      <table className="w-full min-w-4xl">
        <thead className="bg-muted">
          <tr>
            <th scope="col" className={th}>
              {t('version')}
            </th>
            <th scope="col" className={th}>
              {t('status')}
            </th>
            {SHOWN.map((k) => (
              <th key={k} scope="col" className={`${th} text-right`}>
                {t(`kpi.${k}`)}
              </th>
            ))}
            <th scope="col" className={th}>
              {t('madeBy')}
            </th>
            <th scope="col" className={`${th} text-right`}>
              {t('actions')}
            </th>
          </tr>
        </thead>
        <tbody>
          {plans.map((p) => (
            <tr key={p.id} className="border-t align-top">
              <th scope="row" className="px-3 py-2.5 text-left font-normal">
                <Link
                  to="/plans/$planId/approve"
                  params={{ planId: p.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  v{f.number(p.number)} · {p.name}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {p.validTo
                    ? `${f.date(p.validFrom)} – ${f.date(p.validTo)}`
                    : t('validFrom', { date: f.date(p.validFrom) })}
                </span>
              </th>
              <td className="px-3 py-2.5">
                <StatusPill tone={PLAN_TONE[p.status]}>
                  {t(`common:planStatus.${p.status}`)}
                </StatusPill>
              </td>
              {SHOWN.map((k) => (
                <td key={k} className="px-3 py-2.5 text-right">
                  {p.kpis[k] === undefined ? '–' : formatKpi(f, k, p.kpis[k])}
                </td>
              ))}
              <td className="px-3 py-2.5 whitespace-nowrap">
                {p.createdBy.name}
                <span className="block text-xs text-muted-foreground">
                  {f.dateTime(p.createdAt)}
                </span>
              </td>
              <td className="px-3 py-2.5">
                <div className="flex justify-end gap-2">
                  {live && live !== p && (
                    <Link
                      to="/plans/$planId/compare/$otherId"
                      params={{ planId: live.id, otherId: p.id }}
                      aria-label={t('compareVersion', { n: f.number(p.number) })}
                      className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                    >
                      {t('compare')}
                    </Link>
                  )}
                  {p.status === 'pending_approval' && (
                    <Link
                      to="/plans/$planId/approve"
                      params={{ planId: p.id }}
                      aria-label={t('reviewVersion', { n: f.number(p.number) })}
                      className={buttonVariants({ size: 'sm' })}
                    >
                      {t('review')}
                    </Link>
                  )}
                  <PlanActions plan={p} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
