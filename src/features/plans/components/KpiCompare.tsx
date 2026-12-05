import { cn } from 'cn'
import { useTranslation } from 'react-i18next'
import type { PlanVersion } from '@/shared/api/generated/model'
import { useFormat, type Format } from '@/shared/i18n/useFormat'
import { compareKpis, type KpiKey } from '../lib/kpis'

export function formatKpi(f: Format, key: KpiKey, value: number): string {
  switch (key) {
    case 'medianDayMinutes':
    case 'travelMinutesPerDay':
      return f.duration(value)
    case 'workloadSpread':
    case 'acceptanceRate':
      return f.percent(value)
    default:
      return f.number(value)
  }
}

const isShare = (key: KpiKey) => key === 'workloadSpread' || key === 'acceptanceRate'

export function KpiCompare({ base, other }: { base: PlanVersion; other: PlanVersion }) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <div role="region" aria-label={t('diff.summary')} tabIndex={0} className="overflow-x-auto">
      <table className="w-full">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-1.5 pr-3 text-left font-medium">
              {t('diff.measure')}
            </th>
            {[base, other].map((p) => (
              <th key={p.id} scope="col" className="px-3 py-1.5 text-right font-medium">
                v{f.number(p.number)}
              </th>
            ))}
            <th scope="col" className="py-1.5 pl-3 text-right font-medium">
              {t('diff.change')}
            </th>
          </tr>
        </thead>
        <tbody>
          {compareKpis(base.kpis, other.kpis).map(({ key, before, after, verdict }) => (
            <tr key={key} className="border-t hover:bg-muted/40">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                {t(`kpi.${key}`)}
              </th>
              <td className="px-3 py-1.5 text-right whitespace-nowrap">
                {formatKpi(f, key, before)}
              </td>
              <td className="px-3 py-1.5 text-right font-medium whitespace-nowrap">
                {formatKpi(f, key, after)}
              </td>
              <td
                className={cn(
                  'py-1.5 pl-3 text-right font-medium whitespace-nowrap',
                  verdict === 'better' && 'text-success',
                  verdict && verdict !== 'better' && 'text-warning',
                )}
              >
                {isShare(key)
                  ? t('diff.points', {
                      n: f.signed((after - before) * 100, { maximumFractionDigits: 0 }),
                    })
                  : f.signed(after / Math.max(1, before) - 1, {
                      style: 'percent',
                      maximumFractionDigits: 1,
                    })}
                {verdict && (
                  <span
                    className={cn(
                      'ml-1.5 text-xs',
                      verdict === 'better' ? 'text-success' : 'text-warning',
                    )}
                  >
                    {t(`diff.${verdict}`)}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
