import { BarChart, LineChart, ScatterChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components'
import { init, use as register, type EChartsCoreOption, type EChartsType } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { useEffect, useRef } from 'react'
import { usePrefs } from '@/shared/state/prefs'
import { readTheme, type ChartTheme } from './theme'

register([
  BarChart,
  LineChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  MarkLineComponent,
  SVGRenderer,
])

interface EChartProps {
  /** Wrap in useCallback: the chart is redrawn whenever this changes. */
  option: (theme: ChartTheme) => EChartsCoreOption
  /** One sentence saying what the chart shows. The numbers belong in a table next to it. */
  label: string
  className?: string
}

/** Import through React.lazy. */
export default function EChart({ option, label, className = 'h-72' }: EChartProps) {
  const container = useRef<HTMLDivElement>(null)
  const chart = useRef<EChartsType>(null)
  const theme = usePrefs((s) => s.theme)

  useEffect(() => {
    const element = container.current
    if (!element) return
    const instance = init(element, undefined, { renderer: 'svg' })
    chart.current = instance
    const observer = new ResizeObserver(() => instance.resize())
    observer.observe(element)
    return () => {
      observer.disconnect()
      instance.dispose()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    const animation = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    chart.current?.setOption(
      { animation, animationDuration: 300, ...option(readTheme()) },
      { notMerge: true },
    )
  }, [option, theme])

  return <div ref={container} role="img" aria-label={label} className={className} />
}
