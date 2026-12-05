import type { LayersList, PickingInfo } from '@deck.gl/core'
import { MapLibreOverlay } from '@deck.gl/maplibre'
import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { usePrefs } from '@/shared/state/prefs'
import { basemapStyle, type Basemap } from './basemap'
import { LassoTool, type Ring } from './LassoTool'

setWorkerUrl(workerUrl)

/** West, south, east, north. */
export type Bounds = [number, number, number, number]
export const BANGLADESH: Bounds = [88, 20.6, 92.7, 26.7]

export interface MapLabel {
  id: string
  text: string
  lng: number
  lat: number
}

interface MapCanvasProps {
  label: string
  layers: LayersList
  /** The map moves whenever this changes. */
  bounds: Bounds
  basemap?: Basemap
  /** Plain HTML, because GPU text cannot shape Bangla. Keep it to a few dozen. */
  labels?: readonly MapLabel[]
  onZoom?: (zoom: number) => void
  tooltip?: (info: PickingInfo) => string | null
  lasso?: { onFinish: (ring: Ring) => void; onCancel: () => void }
  onReady?: (map: MapLibreMap) => void
  children?: ReactNode
}

export function MapCanvas({
  label,
  layers,
  bounds,
  basemap = 'districts',
  labels,
  onZoom,
  tooltip,
  lasso,
  onReady,
  children,
}: MapCanvasProps) {
  const { t } = useTranslation()
  const theme = usePrefs((s) => s.theme)
  const container = useRef<HTMLDivElement>(null)
  const overlay = useRef<MapLibreOverlay>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [failed, setFailed] = useState(false)
  const initial = useRef({ theme, bounds, basemap, onZoom, onReady })
  const shownTheme = useRef(theme)

  useEffect(() => {
    if (!container.current) return
    let instance: MapLibreMap
    try {
      instance = new MapLibreMap({
        container: container.current,
        style: basemapStyle(initial.current.theme, initial.current.basemap),
        bounds: initial.current.bounds,
        fitBoundsOptions: { padding: 16 },
        minZoom: 5,
        maxZoom: 17,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: { compact: initial.current.basemap !== 'streets' },
        // The search params hold the state worth sharing; the camera is not part of it.
        hash: false,
      })
    } catch {
      // No WebGL 2 on this device. Every map has a list next to it that does the same job.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true)
      return
    }
    instance.touchZoomRotate.disableRotation()
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    const deck = new MapLibreOverlay({ interleaved: true, layers: [] })
    instance.addControl(deck)
    overlay.current = deck
    const reportZoom = () => initial.current.onZoom?.(instance.getZoom())
    instance.on('zoomend', reportZoom)
    instance.once('load', () => {
      reportZoom()
      setMap(instance)
      initial.current.onReady?.(instance)
    })
    return () => {
      overlay.current = null
      instance.remove()
      setMap(null)
    }
  }, [])

  useEffect(() => {
    initial.current.onZoom = onZoom
  }, [onZoom])

  useEffect(() => {
    if (!map || shownTheme.current === theme) return
    shownTheme.current = theme
    map.setStyle(basemapStyle(theme, initial.current.basemap))
  }, [map, theme])

  useEffect(() => {
    if (!map) return
    overlay.current?.setProps({
      layers,
      getTooltip: (info: PickingInfo) => {
        const text = tooltip?.(info)
        return text ? { text, className: 'map-tooltip', style: {} } : null
      },
      getCursor: ({ isHovering, isDragging }) =>
        isDragging ? 'grabbing' : isHovering ? 'pointer' : 'grab',
    })
  }, [map, layers, tooltip])

  const [west, south, east, north] = bounds
  useEffect(() => {
    map?.fitBounds([west, south, east, north], { padding: 44, maxZoom: 15, duration: 600 })
  }, [map, west, south, east, north])

  useEffect(() => {
    if (!map || !labels) return
    const markers = labels.map(({ text, lng, lat }) => {
      const element = document.createElement('span')
      element.className = 'map-label'
      element.textContent = text
      return new Marker({ element }).setLngLat([lng, lat]).addTo(map)
    })
    return () => markers.forEach((m) => m.remove())
  }, [map, labels])

  return (
    <div className="relative isolate size-full min-h-72 overflow-hidden rounded-md border bg-muted">
      {failed ? (
        <p className="p-8 text-center text-muted-foreground">{t('map.unsupported')}</p>
      ) : (
        <div ref={container} role="region" aria-label={label} className="absolute! inset-0" />
      )}
      {map && lasso && (
        <LassoTool toLngLat={(x, y) => map.unproject([x, y]).toArray()} {...lasso} />
      )}
      {children}
    </div>
  )
}
