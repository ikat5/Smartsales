const R = 26 // hex circumradius
const W = Math.sqrt(3) * R
const COLS = 22
const ROWS = 24

// Deterministic pseudo-random in [0,1) so the art is identical on every render and paused frame.
const rnd = (i: number, j: number) => {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
  return x - Math.floor(x)
}

const cells = Array.from({ length: COLS * ROWS }, (_, n) => {
  const i = n % COLS
  const j = Math.floor(n / COLS)
  const cx = i * W + (j % 2 ? W / 2 : 0)
  const cy = j * R * 1.5
  const pts = Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (60 * k - 30)
    return `${(cx + (R - 1.5) * Math.cos(a)).toFixed(1)},${(cy + (R - 1.5) * Math.sin(a)).toFixed(1)}`
  }).join(' ')
  const r = rnd(i, j)
  return { pts, hot: r > 0.9 ? 0.5 : r > 0.78 ? 0.22 : 0 }
})

/** Quiet H3-style hex field for the sign-in screen. Decorative: hidden from assistive tech. */
export function HexField() {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${COLS * W} ${ROWS * R * 1.5}`}
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full [mask-image:radial-gradient(ellipse_75%_65%_at_55%_50%,#000_20%,transparent_95%)] text-primary"
    >
      <g className="hex-drift">
        {cells.map((c, n) => (
          <polygon
            key={n}
            points={c.pts}
            fill="currentColor"
            fillOpacity={c.hot}
            stroke="currentColor"
            strokeOpacity={0.22}
            strokeWidth={1}
          />
        ))}
        <path
          d="M40 520 C 180 430, 260 470, 340 360 S 520 260, 610 150"
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.55}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray="2 9"
        />
        <circle cx={610} cy={150} r={5} fill="currentColor" />
        <circle cx={610} cy={150} r={14} fill="none" stroke="currentColor" strokeOpacity={0.4} />
      </g>
    </svg>
  )
}
