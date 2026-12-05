import { expect, it } from 'vitest'
import { basemapStyle } from '../basemap'

it('keeps maps that do not opt into streets self-contained', () => {
  const style = basemapStyle('light')
  expect(Object.keys(style.sources)).toEqual(['districts'])
  expect(style.layers.some((layer) => layer.type === 'raster')).toBe(false)
})

it.each(['light', 'dark'] as const)(
  'keeps local geography below street tiles and district borders above them in %s mode',
  (theme) => {
    const style = basemapStyle(theme, 'streets')
    const layerIds = style.layers.map((layer) => layer.id)
    expect(style.sources.districts?.type).toBe('geojson')
    expect(layerIds.indexOf('land')).toBeLessThan(layerIds.indexOf('streets'))
    expect(layerIds.indexOf('streets')).toBeLessThan(layerIds.indexOf('borders'))

    const streets = style.sources.streets
    expect(streets?.type).toBe('raster')
    if (streets?.type !== 'raster') throw new Error('Missing street tiles')
    expect(streets.tiles).toEqual(['https://tile.openstreetmap.org/{z}/{x}/{y}.png'])
    expect(streets.attribution).toContain('https://www.openstreetmap.org/copyright')
    // The public provider receives only geographic tile coordinates, never API tokens.
    expect(streets.tiles?.every((url) => !url.includes('?'))).toBe(true)
  },
)
