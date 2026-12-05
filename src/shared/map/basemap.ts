import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import districtsUrl from '@/shared/geo/bd-districts.json?url'

const COLORS = {
  light: { ground: '#e4ebed', land: '#fbfcfc', border: '#c3ced1' },
  dark: { ground: '#12191b', land: '#1f2a2d', border: '#3e4d52' },
} as const

export type Basemap = 'districts' | 'streets'

/** Street tiles contain public geography only; business overlays stay in the app. */
export function basemapStyle(
  theme: 'light' | 'dark',
  basemap: Basemap = 'districts',
): StyleSpecification {
  const c = COLORS[theme]
  const streets: LayerSpecification[] =
    basemap === 'streets'
      ? [
          {
            id: 'streets',
            type: 'raster',
            source: 'streets',
            paint: {
              'raster-saturation': theme === 'dark' ? -0.65 : -0.2,
              'raster-brightness-max': theme === 'dark' ? 0.6 : 1,
            },
          },
        ]
      : []
  return {
    version: 8,
    sources: {
      districts: {
        type: 'geojson',
        data: new URL(districtsUrl, window.location.href).href,
        attribution: 'Borders: geoBoundaries (BBS, OCHA ROAP), CC BY 3.0 IGO',
      },
      ...(basemap === 'streets'
        ? {
            streets: {
              type: 'raster' as const,
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              maxzoom: 19,
              // Browser HTTP caching applies; public tiles are not precached for offline use.
              bounds: [87.5, 20, 93.2, 27.2] as [number, number, number, number],
              attribution:
                '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
            },
          }
        : {}),
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      { id: 'land', type: 'fill', source: 'districts', paint: { 'fill-color': c.land } },
      // Bundled geography remains visible if street tiles are unavailable.
      ...streets,
      {
        id: 'borders',
        type: 'line',
        source: 'districts',
        paint: {
          'line-color': c.border,
          // The borders are simplified for the country view and look wrong up close.
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 1, 10.5, 0],
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 12, 1.6],
        },
      },
    ],
  }
}
