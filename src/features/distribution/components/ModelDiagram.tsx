import type { Kind } from '../api'

/** Nodes of the three small pictures: x, y in a 300 x 150 box. */
const FACTORY: [number, number] = [34, 75]
const SHOPS = (x: number, ys: number[]) => ys.map((y): [number, number] => [x, y])

interface Leg {
  from: [number, number]
  to: [number, number]
}

function layout(kind: Kind): {
  depots: [number, number][]
  shops: [number, number][]
  legs: Leg[]
} {
  if (kind === 'A') {
    const shops = SHOPS(262, [20, 47, 75, 103, 130])
    return { depots: [], shops, legs: shops.map((to) => ({ from: FACTORY, to })) }
  }
  if (kind === 'B') {
    const depots: [number, number][] = [
      [150, 42],
      [150, 108],
    ]
    const shops = SHOPS(262, [18, 42, 66, 84, 108, 132])
    return {
      depots,
      shops,
      legs: [
        ...depots.map((to) => ({ from: FACTORY, to })),
        ...shops.map((to, i) => ({ from: depots[i < 3 ? 0 : 1] ?? FACTORY, to })),
      ],
    }
  }
  const depot: [number, number] = [150, 112]
  const near = SHOPS(262, [18, 45, 72])
  const far = SHOPS(262, [102, 132])
  return {
    depots: [depot],
    shops: [...near, ...far],
    legs: [
      ...near.map((to) => ({ from: FACTORY, to })),
      { from: FACTORY, to: depot },
      ...far.map((to) => ({ from: depot, to })),
    ],
  }
}

const reduced = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A moving picture of how goods travel in one model: factory, depots (diamonds), shops. */
export function ModelDiagram({ kind, label }: { kind: Kind; label: string }) {
  const { depots, shops, legs } = layout(kind)
  const still = reduced()
  return (
    <svg viewBox="0 0 300 150" role="img" aria-label={label} className="h-36 w-full">
      {legs.map((l, i) => {
        const d = `M${l.from[0]},${l.from[1]} L${l.to[0]},${l.to[1]}`
        return (
          <g key={d}>
            <path d={d} className="stroke-muted-foreground/40" strokeWidth={1.5} fill="none" />
            {!still && (
              <circle r={3.5} className="fill-primary">
                <animateMotion
                  dur="2.4s"
                  begin={`${(i % 5) * 0.45}s`}
                  repeatCount="indefinite"
                  path={d}
                />
              </circle>
            )}
          </g>
        )
      })}
      <rect
        x={FACTORY[0] - 16}
        y={FACTORY[1] - 16}
        width={32}
        height={32}
        rx={5}
        className="fill-foreground"
      />
      <text
        x={FACTORY[0]}
        y={FACTORY[1] + 4}
        textAnchor="middle"
        className="fill-background text-[11px] font-bold"
      >
        F
      </text>
      {depots.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect
            x={x - 11}
            y={y - 11}
            width={22}
            height={22}
            transform={`rotate(45 ${x} ${y})`}
            className="fill-amber-500"
          />
          <text x={x} y={y + 4} textAnchor="middle" className="fill-white text-[10px] font-bold">
            D
          </text>
        </g>
      ))}
      {shops.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={7} className="fill-emerald-600" />
      ))}
    </svg>
  )
}
