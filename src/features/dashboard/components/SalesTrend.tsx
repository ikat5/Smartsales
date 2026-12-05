import type { EChartsCoreOption } from 'echarts/core'
import { lazy, Suspense, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Measured } from '@/shared/api/generated/model'
import type { ChartTheme } from '@/shared/charts/theme'
import { TypeBadge } from '@/shared/components/TypeBadge'
import { useFormat } from '@/shared/i18n/useFormat'
import { Skeleton } from '@/shared/ui/skeleton'

const EChart = lazy(() => import('@/shared/charts/EChart'))
const TYPES = ['historical_target', 'actual_sales'] as const

export function SalesTrend({ trend }: { trend: readonly Measured[] }) {
  const { t } = useTranslation(['dashboard', 'common'])
  const f = useFormat()
  const months = useMemo(() => {
    const starts = [...new Set(trend.map((m) => m.period.start))].sort()
    return starts.flatMap((start) => {
      const points = trend.filter((m) => m.period.start === start)
      const first = points[0]
      if (!first) return []
      const values = TYPES.map((type) => points.find((m) => m.type === type)?.value ?? null)
      return [{ label: f.period(first.period), values }]
    })
  }, [trend, f])

  const option = useCallback(
    (theme: ChartTheme): EChartsCoreOption => ({
      grid: { left: 8, right: 16, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        data: months.map((m) => m.label),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.grid } },
        axisLabel: { color: theme.muted, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitNumber: 4,
        axisLabel: { color: theme.muted, formatter: (v: number) => f.money(v) },
        splitLine: { lineStyle: { color: theme.grid, opacity: 0.5 } },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: theme.muted, type: 'solid' } },
        backgroundColor: theme.surface,
        borderColor: theme.grid,
        extraCssText: 'border-radius:8px;box-shadow:0 8px 24px -10px rgb(0 0 0 / 0.25)',
        textStyle: { color: theme.text, fontSize: 12 },
        valueFormatter: (v: number) => f.money(v),
      },
      series: TYPES.map((type, i) => ({
        type: 'line',
        name: t(`common:numberType.${type}`),
        showSymbol: false,
        symbolSize: 8,
        lineStyle: { width: 2, color: theme.type(type) },
        itemStyle: { color: theme.type(type), borderColor: theme.surface, borderWidth: 2 },
        data: months.map((m) => m.values[i] ?? null),
      })),
    }),
    [months, f, t],
  )

  return (
    <figure>
      <p className="mb-1 flex flex-wrap gap-x-5 text-xs">
        {TYPES.map((type) => (
          <TypeBadge key={type} type={type} />
        ))}
      </p>
      <Suspense fallback={<Skeleton className="h-60" />}>
        <EChart option={option} label={t('trendLabel')} className="h-60" />
      </Suspense>
      <details className="mt-2">
        <summary className="w-fit cursor-pointer text-xs text-primary underline underline-offset-4">
          {t('common:showTable')}
        </summary>
        <table className="mt-2 w-full max-w-md text-xs">
          <thead>
            <tr>
              <th scope="col" className="py-1 text-left font-medium">
                {t('month')}
              </th>
              {TYPES.map((type) => (
                <th key={type} scope="col" className="py-1 text-right font-medium">
                  {t(`common:numberType.${type}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.label} className="border-t">
                <th scope="row" className="py-1 text-left font-normal">
                  {m.label}
                </th>
                {TYPES.map((type, i) => (
                  <td key={type} className="py-1 text-right">
                    {m.values[i] == null ? '–' : f.money(m.values[i])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
