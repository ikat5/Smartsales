import type { StyleSpecification } from 'maplibre-gl'

/**
 * OpenStreetMap street tiles, so roads, towns and rivers look real. The browser asks
 * tile.openstreetmap.org only for pictures of the visible area; no company data is sent.
 * shortcut: the public OSM server allows light use only; switch to a hosted tile service for real use.
 */
export function basemapStyle(theme: 'light' | 'dark'): StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'osm',
        type: 'raster',
        source: 'osm',
        paint: theme === 'dark' ? { 'raster-brightness-max': 0.55, 'raster-saturation': -0.4 } : {},
      },
    ],
  }
}
