import type { EChartsCoreOption } from 'echarts/core'
import { lazy, Suspense, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { NumberType, ProductUnit } from '@/shared/api/generated/model'
import type { ChartTheme } from '@/shared/charts/theme'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { numberTypeColor } from '@/shared/lib/number-type'
import { Skeleton } from '@/shared/ui/skeleton'
import type { FanRow } from '../lib/fan'

const EChart = lazy(() => import('@/shared/charts/EChart'))

type Series = 'actual' | 'p50' | 'band' | 'approved' | 'feasible'
const TYPE: Record<Series, NumberType> = {
  actual: 'actual_sales',
  p50: 'forecast',
  band: 'forecast',
  approved: 'approved_target',
  feasible: 'feasible_production',
}
const SERIES = Object.keys(TYPE) as Series[]

function Key({ series }: { series: Series }) {
  const background = numberTypeColor(TYPE[series])
  if (series === 'band')
    return <span aria-hidden className="h-3 w-5 rounded-[2px] opacity-25" style={{ background }} />
  if (series === 'approved')
    return <span aria-hidden className="size-2.5 rotate-45" style={{ background }} />
  if (series === 'feasible')
    return (
      <span
        aria-hidden
        className="size-3 [clip-path:polygon(50%_0,100%_100%,0_100%)]"
        style={{ background }}
      />
    )
  return <span aria-hidden className="h-0.5 w-5" style={{ background }} />
}

const LABELLED = 5
const size = (h: { effectPct: number }) => Math.abs(h.effectPct)

interface FanChartProps {
  rows: readonly FanRow[]
  productName: string
  unit: ProductUnit
}

export function FanChart({ rows, productName, unit }: FanChartProps) {
  const { t } = useTranslation(['forecast', 'common'])
  const f = useFormat()
  const unitLabel = t(`common:unit.${unit}`)
  const monthName = useCallback((month: string) => f.period(monthPeriod(month)), [f])
  const label = useCallback(
    (s: Series) =>
      s === 'band' ? t('band') : s === 'p50' ? t('middle') : t(`common:numberType.${TYPE[s]}`),
    [t],
  )
  const valueText = useCallback(
    (row: FanRow, s: Series) => {
      if (s === 'band')
        return row.p10 === undefined || row.p90 === undefined ? null : f.range(row.p10, row.p90)
      const value = row[s]
      return value === undefined ? null : f.number(value)
    },
    [f],
  )

  const option = useCallback(
    (theme: ChartTheme): EChartsCoreOption => {
      const line = (color: string) => ({
        type: 'line',
        showSymbol: false,
        symbolSize: 8,
        lineStyle: { width: 2, color },
        itemStyle: { color, borderColor: theme.surface, borderWidth: 2 },
      })
      const marker = (color: string, symbol: string) => ({
        type: 'scatter',
        symbol,
        symbolSize: 13,
        itemStyle: { color, borderColor: theme.surface, borderWidth: 1.5 },
        z: 5,
      })
      const invisible = {
        type: 'line',
        stack: 'range',
        symbol: 'none',
        lineStyle: { opacity: 0 },
        silent: true,
      }
      const forecast = theme.type('forecast')
      return {
        grid: { left: 8, right: 16, top: 24, bottom: 4, containLabel: true },
        textStyle: { fontFamily: 'Inter Variable, Noto Sans Bengali Variable, sans-serif' },
        xAxis: {
          type: 'category',
          data: rows.map((r) => r.month),
          axisTick: { show: false },
          axisLine: { lineStyle: { color: theme.grid } },
          axisLabel: { color: theme.muted, formatter: monthName, hideOverlap: true },
        },
        yAxis: {
          type: 'value',
          splitNumber: 4,
          axisLabel: { color: theme.muted, formatter: (v: number) => f.number(v) },
          splitLine: { lineStyle: { color: theme.grid, opacity: 0.5 } },
        },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'line', lineStyle: { color: theme.muted, type: 'solid' } },
          backgroundColor: theme.surface,
          borderColor: theme.grid,
          extraCssText: 'border-radius:8px;box-shadow:0 8px 24px -10px rgb(0 0 0 / 0.25)',
          textStyle: { color: theme.text, fontSize: 12 },
          // DOM nodes, not an HTML string: names come from customer data.
          formatter: (params: { dataIndex: number }[]) => {
            const row = rows[params[0]?.dataIndex ?? -1]
            const box = document.createElement('div')
            if (!row) return box
            const add = (value: string, text = '') => {
              const strong = document.createElement('strong')
              strong.textContent = value
              const p = document.createElement('div')
              p.append(strong, text && `  ${text}`)
              box.append(p)
            }
            add(monthName(row.month))
            for (const s of SERIES) {
              const value = valueText(row, s)
              if (value) add(value, label(s))
            }
            for (const h of row.holidays) add('', f.pick(h.name, h.nameBn))
            return box
          },
        },
        series: [
          // The range is an invisible base at P10 with the distance to P90 stacked on it.
          { ...invisible, data: rows.map((r) => r.p10 ?? null) },
          {
            ...invisible,
            data: rows.map((r) => (r.p10 === undefined ? null : (r.p90 ?? r.p10) - r.p10)),
            areaStyle: { color: forecast, opacity: 0.16 },
          },
          {
            ...line(forecast),
            data: rows.map((r) => r.p50 ?? null),
            markLine: {
              silent: true,
              symbol: 'none',
              lineStyle: { color: theme.muted, type: 'solid', width: 1, opacity: 0.6 },
              label: { color: theme.muted, fontSize: 11, position: 'end' },
              // Small effects keep their line; their names would collide here and are in the tooltip and list.
              data: rows.flatMap((r) => {
                const [main] = [...r.holidays].sort((x, y) => size(y) - size(x))
                if (!main) return []
                return [
                  {
                    xAxis: r.month,
                    label: {
                      formatter: size(main) >= LABELLED ? f.pick(main.name, main.nameBn) : '',
                    },
                  },
                ]
              }),
            },
          },
          { ...line(theme.type('actual_sales')), data: rows.map((r) => r.actual ?? null) },
          {
            ...marker(theme.type('approved_target'), 'diamond'),
            data: rows.map((r) => r.approved ?? null),
          },
          {
            ...marker(theme.type('feasible_production'), 'triangle'),
            data: rows.map((r) => r.feasible ?? null),
          },
        ],
      }
    },
    [rows, monthName, valueText, label, f],
  )

  return (
    <figure>
      <ul className="mb-1 flex flex-wrap gap-x-5 gap-y-1 text-xs">
        {SERIES.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <Key series={s} />
            {label(s)}
          </li>
        ))}
      </ul>
      <Suspense fallback={<Skeleton className="h-72" />}>
        <EChart option={option} label={t('chartLabel', { name: productName, unit: unitLabel })} />
      </Suspense>
      <details className="mt-2">
        <summary className="w-fit cursor-pointer text-xs text-primary underline underline-offset-4">
          {t('common:showTable')}
        </summary>
        <div
          role="region"
          aria-label={t('chartTitle')}
          tabIndex={0}
          className="mt-2 overflow-x-auto"
        >
          <table className="w-full text-xs">
            <caption className="pb-1 text-left text-muted-foreground">
              {t('tableCaption', { unit: unitLabel })}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="py-1 pr-3 text-left font-medium">
                  {t('month')}
                </th>
                {SERIES.map((s) => (
                  <th key={s} scope="col" className="px-2 py-1 text-right font-medium">
                    {label(s)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month} className="border-t">
                  <th scope="row" className="py-1 pr-3 text-left font-normal whitespace-nowrap">
                    {monthName(r.month)}
                  </th>
                  {SERIES.map((s) => (
                    <td key={s} className="px-2 py-1 text-right whitespace-nowrap">
                      {valueText(r, s) ?? '–'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
