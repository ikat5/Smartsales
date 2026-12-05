import type { StyleSpecification } from 'maplibre-gl'
import districtsUrl from '@/shared/geo/bd-districts.json?url'

const COLORS = {
  light: { ground: '#e4ebed', land: '#fbfcfc', border: '#c3ced1' },
  dark: { ground: '#12191b', land: '#1f2a2d', border: '#3e4d52' },
} as const

/** Self-contained: no third-party tile server sees which area a customer is planning. */
export function basemapStyle(theme: 'light' | 'dark'): StyleSpecification {
  const c = COLORS[theme]
  return {
    version: 8,
    sources: {
      districts: {
        type: 'geojson',
        data: new URL(districtsUrl, window.location.href).href,
        attribution: 'Borders: geoBoundaries (BBS, OCHA ROAP), CC BY 3.0 IGO',
      },
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      { id: 'land', type: 'fill', source: 'districts', paint: { 'fill-color': c.land } },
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
