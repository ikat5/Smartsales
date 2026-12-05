import type { NumberType } from '@/shared/api/generated/model'
import { NUMBER_TYPE_VAR } from '@/shared/lib/number-type'

export interface ChartTheme {
  text: string
  muted: string
  grid: string
  surface: string
  type: (type: NumberType) => string
}

/** ECharts cannot read OKLCH or CSS variables, so each token is painted once and read back as RGB. */
export function readTheme(): ChartTheme {
  const styles = getComputedStyle(document.documentElement)
  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const color = (variable: string) => {
    if (!context) return '#808080'
    context.fillStyle = styles.getPropertyValue(variable)
    context.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data
    return `rgb(${r}, ${g}, ${b})`
  }
  return {
    text: color('--foreground'),
    muted: color('--muted-foreground'),
    grid: color('--border'),
    surface: color('--card'),
    type: (t) => color(NUMBER_TYPE_VAR[t]),
  }
}
