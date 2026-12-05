interface SparklineProps {
  values: readonly number[]
  goal?: number
  label: string
  /** Shown when the pointer rests on a point. */
  pointLabel: (index: number) => string
}

const W = 240
const H = 56
const PAD = 6

/** A small line with an optional goal line. The same numbers are always in a table on the page. */
export function Sparkline({ values, goal, label, pointLabel }: SparklineProps) {
  const all = goal === undefined ? values : [...values, goal]
  const min = Math.min(...all)
  const span = Math.max(...all) - min || 1
  const x = (i: number) => PAD + (i / Math.max(1, values.length - 1)) * (W - 2 * PAD)
  const y = (v: number) => H - PAD - ((v - min) / span) * (H - 2 * PAD)
  const last = values.length - 1
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="w-full">
      {goal !== undefined && (
        <line
          x1={0}
          x2={W}
          y1={y(goal)}
          y2={y(goal)}
          className="stroke-muted-foreground"
          strokeDasharray="3 3"
        />
      )}
      <polyline
        points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-primary"
      />
      <circle
        cx={x(last)}
        cy={y(values[last] ?? min)}
        r={4}
        strokeWidth={2}
        className="fill-primary stroke-card"
      />
      {values.map((_, i) => (
        <rect
          key={i}
          x={x(i) - W / values.length / 2}
          width={W / values.length}
          height={H}
          fill="transparent"
        >
          <title>{pointLabel(i)}</title>
        </rect>
      ))}
    </svg>
  )
}
