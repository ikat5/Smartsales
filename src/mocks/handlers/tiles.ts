import GeoJSONVT from 'geojson-vt'
import { http, HttpResponse } from 'msw'
import Supercluster from 'supercluster'
import vtpbf from 'vt-pbf'
import { world } from '../fixtures/world'
import { inScope, network, problem, queryOf, userFrom } from '../lib/respond'

interface ShopProps {
  id: string
  territoryId: string
  importance: string
  type: string
  status: string
  weight: number
}

const EXTENT = 4096
const indexes = new Map<string, Supercluster<ShopProps, { weight: number }>>()
let territoryIndex: GeoJSONVT | undefined

export function clearTileIndexes() {
  indexes.clear()
  territoryIndex = undefined
}

function shopIndexFor(key: string, accept: (p: ShopProps) => boolean) {
  let index = indexes.get(key)
  if (!index) {
    const w = world()
    index = new Supercluster<ShopProps, { weight: number }>({
      minZoom: 5,
      maxZoom: 11,
      extent: EXTENT,
      radius: EXTENT / 7,
      map: (p) => ({ weight: p.weight }),
      reduce: (acc, p) => {
        acc.weight += p.weight
      },
    })
    index.load(
      w.shops.flatMap((s, i) => {
        if (!s.location) return []
        const properties: ShopProps = {
          id: s.id,
          territoryId: s.territoryId ?? '',
          importance: s.importance,
          type: s.type,
          status: s.status,
          weight: w.weight(i),
        }
        return accept(properties)
          ? [
              {
                type: 'Feature' as const,
                properties,
                geometry: { type: 'Point' as const, coordinates: [s.location.lng, s.location.lat] },
              },
            ]
          : []
      }),
    )
    indexes.set(key, index)
  }
  return index
}

const pbf = (layer: string, tile: unknown) => {
  if (!tile) return new HttpResponse(null, { status: 204 })
  const bytes = vtpbf.fromGeojsonVt(
    { [layer]: tile as Parameters<typeof vtpbf.fromGeojsonVt>[0][string] },
    { version: 2, extent: EXTENT },
  )
  return new HttpResponse(new Uint8Array(bytes), {
    headers: { 'Content-Type': 'application/x-protobuf' },
  })
}

/** Same URLs and layer names as the PostGIS functions behind Martin, so the map code has one path. */
export const tileHandlers = [
  http.get('*/tiles/shops/:z/:x/:y', async ({ params, request }) => {
    await network()
    const user = userFrom(request)
    if (!user) return problem(401, 'Signed out', 'Tiles need an access token.')
    const q = queryOf(request)
    const filters = (['territoryId', 'type', 'status'] as const).map((k) => [k, q.get(k)] as const)
    const key = JSON.stringify([filters, user.territoryScope])
    const index = shopIndexFor(
      key,
      (p) => inScope(user, p.territoryId) && filters.every(([k, v]) => !v || p[k] === v),
    )
    return pbf('shops', index.getTile(Number(params.z), Number(params.x), Number(params.y)))
  }),
  http.get('*/tiles/territories/:z/:x/:y', async ({ params, request }) => {
    await network()
    const user = userFrom(request)
    if (!user) return problem(401, 'Signed out', 'Tiles need an access token.')
    const w = world()
    territoryIndex ??= new GeoJSONVT(
      {
        type: 'FeatureCollection',
        features: w.territories.flatMap((t) => {
          const hull = w.hulls.get(t.id) ?? []
          const first = hull[0]
          return first
            ? [
                {
                  type: 'Feature' as const,
                  properties: { id: t.id, name: t.name },
                  geometry: { type: 'Polygon' as const, coordinates: [[...hull, first]] },
                },
              ]
            : []
        }),
      },
      { maxZoom: 14, extent: EXTENT, tolerance: 2 },
    )
    return pbf(
      'territories',
      territoryIndex.getTile(Number(params.z), Number(params.x), Number(params.y)),
    )
  }),
]
