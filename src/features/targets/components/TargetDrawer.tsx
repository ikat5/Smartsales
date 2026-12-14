import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useSelection } from '@/entities/plan/selection'
import { useCan } from '@/entities/session/session'
import type { TargetDetail } from '@/shared/api/generated/backend/model'
import { ApiError } from '@/shared/api/http'
import { Drawer } from '@/shared/components/Drawer'
import { Figure } from '@/shared/components/Figure'
import { FormField } from '@/shared/components/FormField'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { parseWholeNumber } from '@/shared/lib/format'
import { PlainTable } from '@/shared/table/PlainTable'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Textarea } from '@/shared/ui/textarea'
import { useOverrideTarget, useTarget } from '../api'
import { MIN_REASON } from '../model'

export function TargetDrawer({ targetId, onClose }: { targetId: string; onClose: () => void }) {
  const { t } = useTranslation('targets')
  const { planVersionId } = useSelection()
  const query = useTarget(planVersionId, targetId)
  return (
    <Drawer
      open
      onClose={onClose}
      title={query.data ? `${query.data.shopCode} · SKU ${query.data.product}` : t('detail')}
      description={query.data && `${query.data.district} · ${query.data.distributor}`}
    >
      <QueryView query={query}>{(d) => <Detail planId={planVersionId} d={d} />}</QueryView>
    </Drawer>
  )
}

function Detail({ planId, d }: { planId: string; d: TargetDetail }) {
  const { t } = useTranslation('targets')
  const f = useFormat()
  const can = useCan()
  const total = d.ledger.reduce((n, s) => n + s.value, 0)
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Figure m={d.target} />
        <Figure m={d.lastSales} />
      </div>
      <section>
        <h3 className="mb-1 font-semibold">{t('why')}</h3>
        <p className="rounded-md bg-muted/50 p-3 text-sm">{f.pick(d.cardEn, d.cardBn)}</p>
      </section>
      <section>
        <h3 className="mb-1 font-semibold">{t('ledger')}</h3>
        <p className="mb-2 text-xs text-muted-foreground">{t('ledgerHelp')}</p>
        <PlainTable
          label={t('ledger')}
          rows={d.ledger}
          getRowId={(s) => String(s.position)}
          columns={[
            {
              id: 'step',
              header: t('step'),
              cell: (s) => t(`steps.${s.step as 'plan_share'}`, { defaultValue: s.step }),
            },
            {
              id: 'value',
              header: d.target.unit,
              align: 'end',
              cell: (s) => f.signed(s.value, { maximumFractionDigits: 1 }),
            },
          ]}
        />
        <p className="mt-1 text-right text-sm font-medium tabular-nums">
          {t('total')}: {f.number(total, { maximumFractionDigits: 1 })}
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-semibold">{t('reasons')}</h3>
        <p className="mb-2 text-xs text-muted-foreground">{d.reasonsNote}</p>
        <ul className="space-y-1.5">
          {d.reasons.map((r) => (
            <li key={r.rank} className="flex items-center justify-between gap-3 text-sm">
              <span>{f.pick(r.labelEn, r.labelBn)}</span>
              <span className="text-muted-foreground tabular-nums">
                {f.signed(r.contribution, { maximumFractionDigits: 2 })}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {d.overridden && d.overrideReason && (
        <p className="text-sm">
          <span className="font-medium">{t('overrideReason')}:</span> {d.overrideReason}
        </p>
      )}
      {can('target.override') && <OverrideForm planId={planId} d={d} />}
    </>
  )
}

function OverrideForm({ planId, d }: { planId: string; d: TargetDetail }) {
  const { t } = useTranslation('targets')
  const override = useOverrideTarget()
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const parsed = parseWholeNumber(value)
  const valueError = parsed === null ? t('valueError') : undefined
  const reasonError =
    reason.trim().length < MIN_REASON ? t('reasonError', { n: MIN_REASON }) : undefined
  const serverError =
    override.error instanceof ApiError ? (override.error.detail ?? override.error.title) : undefined
  return (
    <form
      noValidate
      className="space-y-3 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault()
        setTouched(true)
        if (parsed === null || reasonError) return
        override.mutate(
          { planId, targetId: d.id, data: { value: parsed, reason: reason.trim() } },
          {
            onSuccess: () => {
              toast.success(t('saved'))
              setValue('')
              setReason('')
              setTouched(false)
            },
          },
        )
      }}
    >
      <h3 className="font-semibold">{t('override')}</h3>
      <FormField
        label={`${t('newValue')} (${d.target.unit})`}
        error={touched ? valueError : undefined}
      >
        {(props) => (
          <Input
            {...props}
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </FormField>
      <FormField
        label={t('reason')}
        help={t('reasonHelp')}
        error={touched ? reasonError : undefined}
      >
        {(props) => (
          <Textarea {...props} value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
      </FormField>
      {serverError && <p className="text-sm text-destructive">{serverError}</p>}
      <Button type="submit" disabled={override.isPending}>
        {t('save')}
      </Button>
    </form>
  )
}
