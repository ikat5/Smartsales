// Rebuilds src/shared/geo/bd-districts.json from a geoBoundaries ADM2 download.
// Usage: node scripts/build-geo.mjs <geoBoundaries-BGD-ADM2_simplified.geojson>
// Data: geoBoundaries gbOpen BGD ADM2 (BBS, OCHA ROAP), CC BY 3.0 IGO.
import { readFileSync, writeFileSync } from 'node:fs'

const RENAMED = {
  Barisal: 'Barishal',
  Bogra: 'Bogura',
  Brahamanbaria: 'Brahmanbaria',
  Chittagong: 'Chattogram',
  Comilla: 'Cumilla',
  Jessore: 'Jashore',
  Jhalokati: 'Jhalokathi',
  Maulvibazar: 'Moulvibazar',
  Nawabganj: 'Chapainawabganj',
  Netrakona: 'Netrokona',
}

// Snapping every vertex to one shared grid keeps neighbouring borders aligned without topology code.
const GRID = 0.008
const snap = (n) => Number((Math.round(n / GRID) * GRID).toFixed(3))

function simplify(ring) {
  const out = []
  for (const [lng, lat] of ring) {
    const point = [snap(lng), snap(lat)]
    const last = out.at(-1)
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point)
  }
  return out
}

const area = (ring) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length]
      return sum + (x * ny - nx * y) / 2
    }, 0),
  )

const source = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const features = source.features.map(({ geometry, properties }) => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const rings = polygons.map((p) => simplify(p[0])).filter((r) => r.length >= 4)
  rings.sort((a, b) => area(b) - area(a))
  // Tiny islands vanish at planning zoom levels but cost most of the bytes.
  const kept = rings.filter((r, i) => i === 0 || area(r) > 0.002)
  return {
    type: 'Feature',
    properties: { name: RENAMED[properties.shapeName] ?? properties.shapeName },
    geometry: { type: 'MultiPolygon', coordinates: kept.map((r) => [r]) },
  }
})

if (features.length !== 64) throw new Error(`Expected 64 districts, got ${features.length}`)
writeFileSync(
  'src/shared/geo/bd-districts.json',
  JSON.stringify({ type: 'FeatureCollection', features }),
)
