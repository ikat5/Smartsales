export type Point = [number, number]

export function inRing([x, y]: Point, ring: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (!a || !b) continue
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside
  }
  return inside
}

export const KM_PER_DEG = 111

export function distanceKm(a: Point, b: Point): number {
  const dx = (a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180))
  return Math.hypot(dx, a[1] - b[1]) * KM_PER_DEG
}

/** Andrew's monotone chain. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (input: Point[]) => {
    const out: Point[] = []
    for (const p of input) {
      for (;;) {
        const a = out.at(-2)
        const b = out.at(-1)
        if (!a || !b || cross(a, b, p) > 0) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

export function bboxOf(points: readonly Point[]): number[] | undefined {
  if (points.length === 0) return undefined
  const lng = points.map((p) => p[0])
  const lat = points.map((p) => p[1])
  return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)]
}
