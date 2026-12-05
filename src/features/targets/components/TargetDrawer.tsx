import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Can } from '@/entities/session/PermissionGate'
import type { TargetRow } from '@/shared/api/generated/model'
import { Drawer } from '@/shared/components/Drawer'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button, buttonVariants } from '@/shared/ui/button'
import { ifMatch, useAcceptTarget, useOverrideTarget, useTarget } from '../api'
import { REVIEW_TONE } from '../model'
import { DecisionLedger } from './DecisionLedger'
import { OverrideDialog } from './OverrideDialog'
import { ReasonCard } from './ReasonCard'
import { ShapBar } from './ShapBar'

function Section({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      <div className="mt-2">{children}</div>
    </section>
  )
}

export function TargetDrawer({ targetId, onClose }: { targetId: string; onClose: () => void }) {
  const { t } = useTranslation(['targets', 'common'])
  const f = useFormat()
  const query = useTarget(targetId)
  const row = query.data
  return (
    <Drawer
      open
      onClose={onClose}
      title={row ? f.pick(row.name, row.nameBn) : t('common:loading')}
      description={
        row && [row.code, row.territory?.name, row.salesman?.name].filter(Boolean).join(' · ')
      }
      footer={row?.target.level === 'shop' && <Actions row={row} />}
    >
      <QueryView query={query}>{(data) => <Details row={data} />}</QueryView>
    </Drawer>
  )
}

function Details({ row: { target, similarShops, territory } }: { row: TargetRow }) {
  const { t } = useTranslation(['targets', 'common'])
  const f = useFormat()
  return (
    <>
      <section className="flex items-start justify-between gap-4">
        <NumberWithMeta {...target.final} exact />
        <StatusPill tone={REVIEW_TONE[target.reviewStatus]}>
          {t(`common:reviewStatus.${target.reviewStatus}`)}
        </StatusPill>
      </section>
      {target.flags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {target.flags.map((flag) => (
            <li key={flag}>
              <StatusPill tone={flag === 'infeasible' ? 'danger' : 'warning'}>
                {t(`flag.${flag}`)}
              </StatusPill>
            </li>
          ))}
        </ul>
      )}
      <Section title={t('detail.why')}>
        <ReasonCard
          text={target.reasonCard}
          footer={
            similarShops === undefined
              ? undefined
              : t('detail.similar', { n: f.number(similarShops) })
          }
        />
      </Section>
      <Section title={t('detail.before')}>
        <div className="grid gap-4 sm:grid-cols-2">
          {target.historical ? (
            <NumberWithMeta {...target.historical} />
          ) : (
            <p className="text-muted-foreground">{t('detail.noHistory')}</p>
          )}
          {target.actualLastPeriod && <NumberWithMeta {...target.actualLastPeriod} />}
        </div>
      </Section>
      <Section title={t('detail.ledger')} help={t('detail.ledgerHelp')}>
        <DecisionLedger steps={target.ledger} target={target.final.value} />
      </Section>
      {target.shap && target.shap.length > 0 && (
        <Section title={t('detail.shap')} help={t('detail.shapHelp')}>
          <ShapBar items={target.shap} />
        </Section>
      )}
      <Can permission="audit.view">
        <Link
          to="/audit"
          search={{ entity: target.id }}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'self-start' })}
        >
          {t('detail.history')}
        </Link>
      </Can>
      {target.level !== 'shop' && (
        <p className="text-muted-foreground">
          {t('detail.aggregateHelp')}{' '}
          {territory && (
            <Link
              to="/targets"
              search={{ territory: territory.id }}
              className={buttonVariants({ variant: 'link', size: 'sm' })}
            >
              {t('detail.openShops')}
            </Link>
          )}
        </p>
      )}
    </>
  )
}

function Actions({ row }: { row: TargetRow }) {
  const { t } = useTranslation('targets')
  const f = useFormat()
  const { target } = row
  const [changing, setChanging] = useState(false)
  const accept = useAcceptTarget()
  const override = useOverrideTarget()
  return (
    <>
      <Can
        permission="target.override"
        scope={{ territoryId: row.territory?.id }}
        otherwise="disable"
      >
        <Button variant="outline" onClick={() => setChanging(true)}>
          {t('detail.override')}
        </Button>
      </Can>
      {target.reviewStatus === 'pending' && (
        <Can
          permission="target.override"
          scope={{ territoryId: row.territory?.id }}
          otherwise="disable"
        >
          <Button
            disabled={accept.isPending}
            onClick={() =>
              accept.mutate(
                { id: target.id, headers: ifMatch(target) },
                { onSuccess: () => toast.success(t('detail.accepted')) },
              )
            }
          >
            {t('detail.accept')}
          </Button>
        </Can>
      )}
      {changing && (
        <OverrideDialog
          target={target}
          name={f.pick(row.name, row.nameBn)}
          pending={override.isPending}
          onClose={() => setChanging(false)}
          onSave={(data) =>
            override.mutate(
              { id: target.id, data, headers: ifMatch(target) },
              {
                onSuccess: () => {
                  toast.success(t('override.saved'))
                  setChanging(false)
                },
              },
            )
          }
        />
      )}
    </>
  )
}
