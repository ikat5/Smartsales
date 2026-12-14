import type { PickingInfo } from '@deck.gl/core'
import { GeoJsonLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import { useMemo } from 'react'
import { TERRITORY_COLORS } from '@/shared/geo/territory-colors'
import { hexToRgba } from './colors'
import { BANGLADESH, MapCanvas, type Bounds } from './MapCanvas'

export interface MapShape {
  id: string
  name: string
  /** A GeoJSON geometry: polygons for areas, lines for flows. */
  geometry: Record<string, unknown>
  /** Line width in pixels, for flows. */
  width?: number
  /** Hex colour; a territory colour by default. */
  color?: string
}

export interface MapPoint {
  id: string
  name: string
  lng: number
  lat: number
  /** Hex colour; dark grey by default. */
  color?: string
  /** Short text drawn on the point, such as the stop number. */
  label?: string
}

interface GeoMapProps {
  label: string
  shapes?: readonly MapShape[]
  points?: readonly MapPoint[]
  /** Points joined in this order (a beat). */
  path?: readonly MapPoint[]
  className?: string
}

function boundsOf(coordinates: [number, number][]): Bounds {
  if (coordinates.length === 0) return BANGLADESH
  const lng = coordinates.map((c) => c[0])
  const lat = coordinates.map((c) => c[1])
  return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)]
}

function flatten(value: unknown, out: [number, number][]) {
  if (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number') {
    out.push([value[0], value[1]])
  } else if (Array.isArray(value)) {
    for (const v of value) flatten(v, out)
  }
}

const colorOf = (i: number) => TERRITORY_COLORS[i % TERRITORY_COLORS.length] ?? '#0f766e'

/** Areas, flows, shops and a route on the base map. Import through React.lazy. */
export default function GeoMap({
  label,
  shapes = [],
  points = [],
  path = [],
  className = 'h-96',
}: GeoMapProps) {
  const bounds = useMemo(() => {
    const all: [number, number][] = []
    // A route is what the reader looks at, so it sets the view; areas only when there is none.
    if (path.length < 2) for (const s of shapes) flatten(s.geometry.coordinates, all)
    for (const p of [...points, ...path]) all.push([p.lng, p.lat])
    return boundsOf(all)
  }, [shapes, points, path])

  const layers = useMemo(
    () => [
      new GeoJsonLayer({
        id: 'shapes',
        data: {
          type: 'FeatureCollection',
          features: shapes.map((s, i) => ({
            type: 'Feature',
            geometry: s.geometry,
            properties: { name: s.name, color: s.color ?? colorOf(i), width: s.width ?? 2 },
          })),
        } as never,
        pickable: true,
        stroked: true,
        filled: true,
        getFillColor: (f: { properties: { color: string } }) => hexToRgba(f.properties.color, 35),
        getLineColor: (f: { properties: { color: string } }) => hexToRgba(f.properties.color, 230),
        getLineWidth: (f: { properties: { width: number } }) => f.properties.width,
        lineWidthUnits: 'pixels',
      }),
      new PathLayer<MapPoint[]>({
        id: 'path',
        data: path.length > 1 ? [[...path]] : [],
        getPath: (d) => d.map((p): [number, number] => [p.lng, p.lat]),
        getColor: [37, 99, 235, 200],
        getWidth: 3,
        widthUnits: 'pixels',
        jointRounded: true,
      }),
      new ScatterplotLayer<MapPoint>({
        id: 'points',
        data: [...points, ...path],
        pickable: true,
        getPosition: (p) => [p.lng, p.lat],
        radiusUnits: 'pixels',
        getRadius: (p) => (p.label ? 10 : 5),
        getFillColor: (p) => (p.color ? hexToRgba(p.color, 235) : [22, 40, 45, 220]),
        stroked: true,
        getLineColor: [255, 255, 255, 255],
        lineWidthUnits: 'pixels',
        getLineWidth: 1,
      }),
      new TextLayer<MapPoint>({
        id: 'labels',
        data: [...points, ...path].filter((p) => p.label),
        getPosition: (p) => [p.lng, p.lat],
        getText: (p) => p.label ?? '',
        getSize: 11,
        getColor: [255, 255, 255, 255],
        fontWeight: 700,
      }),
    ],
    [shapes, points, path],
  )

  const tooltip = ({ object }: PickingInfo) => {
    if (!object) return null
    const o = object as { name?: string; properties?: { name?: string } }
    return o.name ?? o.properties?.name ?? null
  }

  return (
    <div className={`relative overflow-hidden rounded-md border ${className}`}>
      <MapCanvas label={label} layers={layers} bounds={bounds} tooltip={tooltip} />
    </div>
  )
}
