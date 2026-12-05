import { useTranslation } from 'react-i18next'
import type { ForecastDetail, ForecastMetrics } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'

const EXPECTED_COVERAGE = 0.8

export function AccuracyTable({ detail: { m1, m2, product } }: { detail: ForecastDetail }) {
  const { t } = useTranslation(['forecast', 'common'])
  const f = useFormat()
  const rows: { label: string; help: string; value: (m: ForecastMetrics) => string }[] = [
    { label: t('wape'), help: t('wapeHelp'), value: (m) => f.percent(m.wape) },
    {
      label: t('mae'),
      help: t('maeHelp', { unit: t(`common:unit.${product.unit}`) }),
      value: (m) => f.number(m.mae, { maximumFractionDigits: 0 }),
    },
    {
      label: t('bias'),
      help: t('biasHelp'),
      value: (m) => f.signed(m.bias, { style: 'percent', maximumFractionDigits: 0 }),
    },
    {
      label: t('coverage'),
      help: t('coverageHelp', { p: f.percent(EXPECTED_COVERAGE) }),
      value: (m) => f.percent(m.intervalCoverage),
    },
  ]
  return (
    <table className="w-full">
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th scope="col" className="py-1 text-left font-medium">
            {t('measure')}
          </th>
          <th scope="col" className="px-2 py-1 text-right font-medium">
            {t('horizonM1')}
          </th>
          <th scope="col" className="py-1 text-right font-medium">
            {t('horizonM2')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t align-top">
            <th scope="row" className="py-1.5 text-left font-normal">
              {r.label}
              <span className="block text-xs text-muted-foreground">{r.help}</span>
            </th>
            <td className="px-2 py-1.5 text-right">{r.value(m1.metrics)}</td>
            <td className="py-1.5 text-right">{r.value(m2.metrics)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
