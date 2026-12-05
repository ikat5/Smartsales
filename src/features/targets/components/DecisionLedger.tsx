import { cn } from 'cn'
import { TriangleAlertIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { LedgerStep } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { ledgerAddsUp, waterfall, type LedgerBar } from '../lib/ledger'

const BAR: Record<LedgerBar['kind'], string> = {
  total: 'bg-foreground/70',
  up: 'bg-primary',
  down: 'bg-warning',
  flat: 'bg-muted-foreground',
}

/** The steps from the first estimate to the target, as a table whose middle column is a waterfall. */
export function DecisionLedger({
  steps,
  target,
}: {
  steps: readonly LedgerStep[]
  target: number
}) {
  const { t } = useTranslation('targets')
  const f = useFormat()
  const bars = waterfall(steps)
  const max = Math.max(1, ...bars.flatMap((b) => [b.from, b.to]))
  const percent = (v: number) => `${(Math.max(0, v) / max) * 100}%`
  return (
    <div>
      {!ledgerAddsUp(steps, target) && (
        <p
          role="alert"
          className="mb-2 flex gap-2 rounded-md bg-danger-surface p-2.5 text-destructive"
        >
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t('detail.ledgerBroken')}
        </p>
      )}
      <table className="w-full">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-1 text-left font-medium">
              {t('detail.step')}
            </th>
            <th scope="col" aria-hidden className="w-1/4" />
            <th scope="col" className="px-2 py-1 text-right font-medium">
              {t('detail.effect')}
            </th>
            <th scope="col" className="py-1 text-right font-medium">
              {t('detail.result')}
            </th>
          </tr>
        </thead>
        <tbody>
          {bars.map(({ step, from, to, kind }) => (
            <tr
              key={step.kind}
              className={cn(
                'border-t align-top',
                step.kind === 'final' && 'border-t-2 border-t-foreground/40 font-semibold',
              )}
            >
              <th scope="row" className="py-2 pr-3 text-left font-medium">
                {t(`steps.${step.kind}`)}
                <span className="block text-xs font-normal text-muted-foreground">
                  {f.pick(step.note, step.noteBn)}
                </span>
                {step.actor && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {step.actor.name}, {f.dateTime(step.at)}
                  </span>
                )}
                {step.reason && <q className="mt-0.5 block text-xs font-normal">{step.reason}</q>}
              </th>
              <td aria-hidden className="py-2">
                <span className="relative block h-5">
                  <span
                    className={cn('absolute inset-y-1 min-w-0.5 rounded-[2px]', BAR[kind])}
                    style={{
                      left: percent(Math.min(from, to)),
                      width: percent(Math.abs(to - from)),
                    }}
                  />
                </span>
              </td>
              <td className="px-2 py-2 text-right">
                {kind === 'total' ? '' : f.signed(step.delta)}
              </td>
              <td className="py-2 text-right">{f.number(step.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
