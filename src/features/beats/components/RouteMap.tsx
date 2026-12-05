import { PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { LatLng } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { hexToRgba } from '@/shared/map/colors'
import { MapCanvas, type Bounds } from '@/shared/map/MapCanvas'
import type { Stop } from '../model'

interface RouteMapProps {
  depot: LatLng
  stops: readonly Stop[]
  color: string
  activeSeq?: number
  onStop: (seq: number) => void
}

interface MapStop {
  seq: number
  name: string
  position: [number, number]
}

export default function RouteMap({ depot, stops, color, activeSeq, onStop }: RouteMapProps) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const points = useMemo(
    () =>
      stops.flatMap(({ visit, shop }): MapStop[] =>
        shop?.location
          ? [
              {
                seq: visit.seq,
                name: f.pick(shop.name, shop.nameBn),
                position: [shop.location.lng, shop.location.lat],
              },
            ]
          : [],
      ),
    [stops, f],
  )
  const start = useMemo((): [number, number] => [depot.lng, depot.lat], [depot.lng, depot.lat])
  const bounds = useMemo((): Bounds => {
    const all = [start, ...points.map((p) => p.position)]
    const lng = all.map((p) => p[0])
    const lat = all.map((p) => p[1])
    return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)]
  }, [start, points])

  const layers = useMemo(() => {
    const line = hexToRgba(color)
    return [
      new PathLayer<[number, number][]>({
        id: 'route',
        data: [[start, ...points.map((p) => p.position), start]],
        getPath: (d) => d,
        getColor: line,
        getWidth: 3,
        widthUnits: 'pixels',
        jointRounded: true,
        capRounded: true,
      }),
      new ScatterplotLayer<MapStop>({
        id: 'stops',
        data: points,
        pickable: true,
        getPosition: (p) => p.position,
        radiusUnits: 'pixels',
        getRadius: (p) => (p.seq === activeSeq ? 15 : 11),
        // Dark discs keep the white stop numbers readable on all twelve territory colours.
        getFillColor: [22, 40, 45, 255],
        stroked: true,
        lineWidthUnits: 'pixels',
        getLineWidth: (p) => (p.seq === activeSeq ? 5 : 2.5),
        getLineColor: line,
        updateTriggers: { getRadius: activeSeq, getLineWidth: activeSeq },
        onClick: ({ object }) => {
          if (object) onStop((object as MapStop).seq)
          return true
        },
      }),
      new TextLayer<MapStop>({
        id: 'stop-numbers',
        data: points,
        getPosition: (p) => p.position,
        getText: (p) => f.number(p.seq),
        getSize: 11,
        getColor: [255, 255, 255, 255],
        fontFamily: 'Inter Variable, Noto Sans Bengali Variable, sans-serif',
        fontWeight: 600,
        characterSet: 'auto',
        updateTriggers: { getText: f },
      }),
    ]
  }, [start, points, color, activeSeq, onStop, f])

  const labels = useMemo(
    () => [{ id: 'depot', text: `◆ ${t('depot')}`, lng: start[0], lat: start[1] }],
    [start, t],
  )

  return (
    <MapCanvas
      label={t('mapLabel')}
      layers={layers}
      bounds={bounds}
      labels={labels}
      tooltip={({ object }) => {
        const stop = object as MapStop | undefined
        return stop?.name ? `${f.number(stop.seq)}. ${stop.name}` : null
      }}
    />
  )
}
