import type { EChartsCoreOption } from 'echarts/core'
import { lazy, Suspense, useCallback } from 'react'
import type { NumberType } from '@/shared/api/generated/model'
import { Skeleton } from '@/shared/ui/skeleton'
import type { ChartTheme } from './theme'

const EChart = lazy(() => import('./EChart'))

/** Series without a number type take these colours in order. */
const PALETTE: readonly NumberType[] = [
  'forecast',
  'approved_target',
  'actual_sales',
  'historical_target',
  'feasible_production',
]

export interface Series {
  name: string
  data: readonly (number | null)[]
  type?: 'line' | 'bar'
  /** Colours the series like that kind of number everywhere else in the app. */
  numberType?: NumberType
  stack?: string
}

interface SimpleChartProps {
  /** One sentence saying what the chart shows. Keep a table of the numbers next to it. */
  label: string
  categories: readonly string[]
  series: readonly Series[]
  format: (value: number) => string
  /** Bars run left to right, categories down the side (tornado, ranking). */
  horizontal?: boolean
  className?: string
}

/** Line and bar charts with the app's theme, tooltip and number format. */
export function SimpleChart({
  label,
  categories,
  series,
  format,
  horizontal = false,
  className = 'h-72',
}: SimpleChartProps) {
  const option = useCallback(
    (theme: ChartTheme): EChartsCoreOption => {
      const category = {
        type: 'category',
        data: categories,
        inverse: horizontal,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.grid } },
        axisLabel: { color: theme.muted, hideOverlap: true },
      }
      const value = {
        type: 'value',
        scale: !series.some((s) => s.type === 'bar'),
        splitNumber: 4,
        axisLabel: { color: theme.muted, formatter: format },
        splitLine: { lineStyle: { color: theme.grid, opacity: 0.5 } },
      }
      return {
        grid: {
          left: 8,
          right: 16,
          top: series.length > 1 ? 28 : 12,
          bottom: 4,
          containLabel: true,
        },
        xAxis: horizontal ? value : category,
        yAxis: horizontal ? category : value,
        legend: series.length > 1 ? { top: 0, textStyle: { color: theme.muted } } : undefined,
        tooltip: {
          trigger: 'axis',
          backgroundColor: theme.surface,
          borderColor: theme.grid,
          textStyle: { color: theme.text, fontSize: 12 },
          valueFormatter: (v: unknown) => (typeof v === 'number' ? format(v) : '–'),
        },
        series: series.map((s, i) => {
          const color = theme.type(s.numberType ?? PALETTE[i % PALETTE.length] ?? 'forecast')
          return {
            type: s.type ?? 'line',
            name: s.name,
            stack: s.stack,
            showSymbol: false,
            barMaxWidth: 28,
            lineStyle: { width: 2, color },
            itemStyle: { color },
            data: s.data,
          }
        }),
      }
    },
    [categories, series, format, horizontal],
  )
  return (
    <Suspense fallback={<Skeleton className={className} />}>
      <EChart option={option} label={label} className={className} />
    </Suspense>
  )
}
