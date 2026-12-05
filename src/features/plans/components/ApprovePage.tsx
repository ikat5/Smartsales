import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { usePlans } from '@/entities/plan/plan'
import { useCan } from '@/entities/session/session'
import type { ApprovalDecision, ChecklistKey, PlanVersion } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button, buttonVariants } from '@/shared/ui/button'
import { Textarea } from '@/shared/ui/textarea'
import { ifMatch, useApprovals, useChecklist, useDecidePlan, usePlan } from '../api'
import { DECISION_TONE, MIN_COMMENT, PLAN_TONE } from '../model'
import { ApprovalChecklist } from './ApprovalChecklist'
import { KpiCompare } from './KpiCompare'
import { PlanActions } from './PlanActions'

export function ApprovePage({ planId }: { planId: string }) {
  return <QueryView query={usePlan(planId)}>{(plan) => <View plan={plan} />}</QueryView>
}

function View({ plan }: { plan: PlanVersion }) {
  const { t } = useTranslation(['plans', 'common'])
  const f = useFormat()
  const live = usePlans().data?.find((p) => p.status === 'published')
  return (
    <>
      <PageHeader
        title={t('approve.title', { n: f.number(plan.number), name: plan.name })}
        description={t('approve.description', { date: f.date(plan.validFrom) })}
        actions={
          <StatusPill tone={PLAN_TONE[plan.status]}>
            {t(`common:planStatus.${plan.status}`)}
          </StatusPill>
        }
      />
      <div className="grid items-start gap-4 xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-4">
          {live && live.id !== plan.id && (
            <Panel
              title={t('approve.against', { n: f.number(live.number) })}
              actions={
                <Link
                  to="/plans/$planId/compare/$otherId"
                  params={{ planId: live.id, otherId: plan.id }}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  {t('approve.seeDiff')}
                </Link>
              }
            >
              <KpiCompare base={live} other={plan} />
            </Panel>
          )}
          <History planId={plan.id} />
        </div>
        {plan.status === 'pending_approval' ? (
          <Decide plan={plan} />
        ) : (
          <Panel title={t(`approve.state.${plan.status}`)}>
            <PlanActions plan={plan} />
          </Panel>
        )}
      </div>
    </>
  )
}

function Decide({ plan }: { plan: PlanVersion }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  const allowed = useCan()('plan.approve')
  const checklist = useChecklist(plan.id)
  const decide = useDecidePlan()
  const [ticked, setTicked] = useState<ReadonlySet<ChecklistKey>>(new Set())
  const [comment, setComment] = useState('')
  const [touched, setTouched] = useState(false)
  const tooShort = comment.trim().length < MIN_COMMENT
  const items = checklist.data ?? []
  const left = items.filter((i) => !ticked.has(i.key)).length

  const tick = (key: ChecklistKey, on: boolean) => {
    const next = new Set(ticked)
    if (on) next.add(key)
    else next.delete(key)
    setTicked(next)
  }
  const send = (decision: ApprovalDecision) => {
    setTouched(true)
    if (tooShort) return
    decide.mutate(
      {
        id: plan.id,
        headers: ifMatch(plan),
        data: {
          decision,
          comment: comment.trim(),
          checklist: items.map(({ key }) => ({ key, ok: ticked.has(key) })),
        },
      },
      { onSuccess: () => toast.success(t(`approve.done.${decision}`)) },
    )
  }

  return (
    <Panel title={t('approve.checklist')} description={t('approve.checklistHelp')}>
      <QueryView query={checklist}>
        {(data) => (
          <ApprovalChecklist
            planId={plan.id}
            items={data}
            ticked={ticked}
            onTick={allowed ? tick : undefined}
          />
        )}
      </QueryView>
      {allowed ? (
        <section aria-label={t('approve.decision')} className="mt-3 space-y-3 border-t pt-3">
          <FormField
            label={t('approve.comment')}
            help={t('approve.commentHelp')}
            error={
              touched && tooShort
                ? t('approve.commentError', { n: f.number(MIN_COMMENT) })
                : undefined
            }
          >
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            )}
          </FormField>
          {left > 0 && (
            <p id="approve-left" className="text-xs text-muted-foreground">
              {t('approve.tickAll', { n: f.number(left) })}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={left > 0 || items.length === 0 || decide.isPending}
              aria-describedby={left > 0 ? 'approve-left' : undefined}
              onClick={() => send('approved')}
            >
              {t('approve.approve')}
            </Button>
            <Button
              variant="outline"
              disabled={decide.isPending}
              onClick={() => send('changes_requested')}
            >
              {t('approve.changes')}
            </Button>
            <Button variant="ghost" disabled={decide.isPending} onClick={() => send('rejected')}>
              {t('approve.reject')}
            </Button>
          </div>
        </section>
      ) : (
        <p className="mt-3 border-t pt-3 text-muted-foreground">{t('approve.noPermission')}</p>
      )}
    </Panel>
  )
}

function History({ planId }: { planId: string }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <Panel title={t('approve.history')}>
      <QueryView query={useApprovals(planId)}>
        {(approvals) =>
          approvals.length === 0 ? (
            <p className="text-muted-foreground">{t('approve.noHistory')}</p>
          ) : (
            <ol className="divide-y">
              {approvals.map((a) => (
                <li key={a.id} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={DECISION_TONE[a.decision]}>
                      {t(`approve.decisionLabel.${a.decision}`)}
                    </StatusPill>
                    <span className="font-medium">{a.actor.name}</span>
                    <span className="text-xs text-muted-foreground">{f.dateTime(a.at)}</span>
                  </p>
                  <p className="mt-1">{a.comment}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('approve.historyChecks', {
                      done: f.number(a.checklist.filter((c) => c.ok).length),
                      all: f.number(a.checklist.length),
                    })}
                  </p>
                </li>
              ))}
            </ol>
          )
        }
      </QueryView>
    </Panel>
  )
}
