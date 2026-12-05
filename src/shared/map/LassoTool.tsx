import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

export type Ring = [number, number][]

interface LassoToolProps {
  toLngLat: (x: number, y: number) => [number, number]
  onFinish: (ring: Ring) => void
  onCancel: () => void
}

const MIN_STEP = 5

/** Draws a free-hand area over the map. Keyboard users select the same shops in the list. */
export function LassoTool({ toLngLat, onFinish, onCancel }: LassoToolProps) {
  const { t } = useTranslation()
  const points = useRef<[number, number][]>([])
  const [path, setPath] = useState('')
  const cancel = useRef(onCancel)
  useEffect(() => {
    cancel.current = onCancel
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancel.current()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const add = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const next: [number, number] = [e.clientX - box.left, e.clientY - box.top]
    const last = points.current.at(-1)
    if (last && Math.hypot(next[0] - last[0], next[1] - last[1]) < MIN_STEP) return
    points.current.push(next)
    setPath(points.current.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(''))
  }

  return (
    <>
      <svg
        data-testid="lasso"
        aria-hidden
        className="absolute inset-0 z-10 size-full cursor-crosshair touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          points.current = []
          add(e)
        }}
        onPointerMove={(e) => e.buttons === 1 && add(e)}
        onPointerUp={() => {
          const ring = points.current.map(([x, y]) => toLngLat(x, y))
          points.current = []
          setPath('')
          if (ring.length >= 3) onFinish(ring)
        }}
        onPointerCancel={() => {
          points.current = []
          setPath('')
        }}
      >
        <path d={path && `${path}Z`} className="fill-primary/15 stroke-primary" strokeWidth={2} />
      </svg>
      <p
        role="status"
        className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-md bg-foreground px-3 py-1.5 text-xs text-background"
      >
        {t('map.lassoHint')}
      </p>
    </>
  )
}
