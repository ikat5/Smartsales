import { CircleCheckIcon, TriangleAlertIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { BalanceMetric, Territory } from '@/shared/api/generated/model'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { useBalance } from '../api'
import { verdict } from '../model'

const TONE = { better: 'success', worse: 'danger', same: 'neutral' } as const

interface BalanceScorecardProps {
  planVersionId: string
  territories: readonly Territory[]
  onTerritory: (id: string) => void
}

export function BalanceScorecard({
  planVersionId,
  territories,
  onTerritory,
}: BalanceScorecardProps) {
  const { t } = useTranslation('territories')
  const f = useFormat()
  const value = (m: BalanceMetric, v: number) =>
    m.key === 'over_shift_territories' ? f.number(v) : f.percent(v)
  return (
    <QueryView query={useBalance(planVersionId)}>
      {({ metrics, infeasibleTerritoryIds }) => (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">{t('balance.help')}</p>
          <table className="w-full">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-1 text-left font-medium">
                  {t('balance.measure')}
                </th>
                <th scope="col" className="px-2 py-1 text-right font-medium">
                  {t('balance.live')}
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  {t('balance.proposed')}
                </th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => {
                const result = verdict(m)
                return (
                  <tr key={m.key} className="border-t align-top">
                    <th scope="row" className="py-2 text-left font-normal">
                      {t(`balance.metric.${m.key}`)}
                    </th>
                    <td className="px-2 py-2 text-right text-muted-foreground">
                      {value(m, m.current)}
                    </td>
                    <td className="py-2 text-right">
                      <span className="block font-medium">{value(m, m.proposed)}</span>
                      <StatusPill tone={TONE[result]}>{t(`balance.${result}`)}</StatusPill>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {infeasibleTerritoryIds.length === 0 ? (
            <p className="flex gap-2 text-success">
              <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t('balance.allFit')}
            </p>
          ) : (
            <section className="rounded-md bg-warning-surface p-3">
              <h3 className="flex gap-2 font-medium text-warning">
                <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t('balance.infeasible')}
              </h3>
              <p className="mt-1 text-xs">{t('balance.infeasibleHelp')}</p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {infeasibleTerritoryIds.map((id) => (
                  <li key={id}>
                    <Button size="sm" variant="outline" onClick={() => onTerritory(id)}>
                      {territories.find((x) => x.id === id)?.name ?? id}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </QueryView>
  )
}
