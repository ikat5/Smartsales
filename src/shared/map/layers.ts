import type { PickingInfo } from '@deck.gl/core'
import { H3HexagonLayer, MVTLayer } from '@deck.gl/geo-layers'
import { ScatterplotLayer } from '@deck.gl/layers'
import { MVTLoader } from '@loaders.gl/mvt'
import type { HexCell, Shop, ShopStatus, ShopType } from '@/shared/api/generated/model'
import { fetchTile } from '@/shared/api/http'
import { env } from '@/shared/config/env'
import { densityColor, hexToRgba, type Rgba } from './colors'

/** Below this zoom the map shows hexagons; from here on, tiles with clusters and then single shops. */
export const TILE_ZOOM = 9

export interface ShopTileFilters {
  territoryId?: string
  type?: ShopType
  status?: ShopStatus
}

interface ShopTileProps {
  id?: string
  territoryId?: string
  importance?: 'A' | 'B' | 'C'
  cluster?: boolean
  point_count?: number
}

interface TerritoryTileProps {
  id: string
  name: string
}

interface TileFeature<P> {
  properties: P
}

const tileUrl = (layer: string, filters: ShopTileFilters = {}) => {
  const query = new URLSearchParams(
    Object.entries(filters).filter((e): e is [string, string] => typeof e[1] === 'string'),
  ).toString()
  return `${env.tilesUrl}/${layer}/{z}/{x}/{y}${query && `?${query}`}`
}

/** deck.gl would load its parser worker from a public CDN, so tiles are parsed with the bundled loader. */
const tileLoading = {
  loaders: [MVTLoader],
  loadOptions: { worker: false },
  // Translucent fills would darken where an old and a new zoom level overlap.
  refinementStrategy: 'no-overlap' as const,
  fetch: async (
    url: string,
    { loadOptions, signal }: { loadOptions?: unknown; signal?: AbortSignal },
  ) =>
    MVTLoader.parse(
      await fetchTile(url, signal),
      loadOptions as Parameters<typeof MVTLoader.parse>[1],
    ),
}

const RADIUS = { A: 6.5, B: 5, C: 3.5 } as const
const NEUTRAL: Rgba = [110, 125, 130, 255]
const WHITE: Rgba = [255, 255, 255, 255]

interface ShopTilesOptions {
  filters: ShopTileFilters
  colorOf: (territoryId: string) => string | undefined
  /** Fades the shops of every other territory, without asking the server for new tiles. */
  focusTerritoryId?: string
  revision: number
  visible: boolean
  formatCount: (n: number) => string
  onShop: (id: string) => void
  onCluster: (lngLat: [number, number]) => void
}

export function shopTilesLayer(o: ShopTilesOptions) {
  const propsOf = (f: unknown) => (f as TileFeature<ShopTileProps>).properties
  return new MVTLayer({
    id: 'shops',
    data: tileUrl('shops', o.filters),
    ...tileLoading,
    binary: true,
    uniqueIdProperty: 'id',
    minZoom: TILE_ZOOM,
    maxZoom: 14,
    visible: o.visible,
    pickable: true,
    pointType: 'circle+text',
    pointRadiusUnits: 'pixels',
    getPointRadius: (f) => {
      const p = propsOf(f)
      return p.cluster
        ? 11 + Math.min(15, Math.sqrt(p.point_count ?? 1))
        : RADIUS[p.importance ?? 'C']
    },
    getFillColor: (f) => {
      const p = propsOf(f)
      if (p.cluster) return [23, 100, 95, 225] as Rgba
      const color = o.colorOf(p.territoryId ?? '')
      const faded = o.focusTerritoryId !== undefined && p.territoryId !== o.focusTerritoryId
      const alpha = faded ? 60 : 235
      return color ? hexToRgba(color, alpha) : ([...NEUTRAL.slice(0, 3), alpha] as Rgba)
    },
    stroked: true,
    getLineColor: WHITE,
    lineWidthUnits: 'pixels',
    getLineWidth: 1,
    getText: (f: unknown) => {
      const p = propsOf(f)
      return p.cluster ? o.formatCount(p.point_count ?? 1) : ''
    },
    getTextSize: 11,
    getTextColor: WHITE,
    textFontFamily: 'Inter Variable, Noto Sans Bengali Variable, sans-serif',
    textFontWeight: 600,
    textCharacterSet: 'auto',
    updateTriggers: {
      getFillColor: [o.focusTerritoryId, o.colorOf],
      getText: o.formatCount,
      getTileData: o.revision,
    },
    onClick: (info: PickingInfo) => {
      const p = propsOf(info.object)
      if (p.cluster) o.onCluster(info.coordinate as [number, number])
      else if (p.id) o.onShop(p.id)
      return true
    },
  })
}

interface TerritoryTilesOptions {
  colorOf: (territoryId: string) => string | undefined
  selectedId?: string
  revision: number
  onSelect: (id: string) => void
}

export function territoryTilesLayer(o: TerritoryTilesOptions) {
  const idOf = (f: unknown) => (f as TileFeature<TerritoryTileProps>).properties.id
  return new MVTLayer({
    id: 'territories',
    data: tileUrl('territories'),
    ...tileLoading,
    binary: true,
    uniqueIdProperty: 'id',
    minZoom: 5,
    maxZoom: 12,
    pickable: true,
    getFillColor: (f) =>
      hexToRgba(o.colorOf(idOf(f)) ?? '#6e7d82', idOf(f) === o.selectedId ? 28 : 8),
    getLineColor: (f) =>
      hexToRgba(o.colorOf(idOf(f)) ?? '#6e7d82', idOf(f) === o.selectedId ? 255 : 165),
    lineWidthUnits: 'pixels',
    getLineWidth: (f) => (idOf(f) === o.selectedId ? 3 : 0.75),
    updateTriggers: {
      getFillColor: [o.selectedId, o.colorOf],
      getLineColor: [o.selectedId, o.colorOf],
      getLineWidth: o.selectedId,
      getTileData: o.revision,
    },
    onClick: (info: PickingInfo) => {
      o.onSelect(idOf(info.object))
      return true
    },
  })
}

export function hexLayer(cells: readonly HexCell[], theme: 'light' | 'dark', visible: boolean) {
  const max = Math.max(1, ...cells.map((c) => c.count))
  return new H3HexagonLayer<HexCell>({
    id: 'hexes',
    data: cells as HexCell[],
    visible,
    pickable: true,
    extruded: false,
    stroked: false,
    coverage: 0.94,
    getHexagon: (c) => c.h3,
    getFillColor: (c) => densityColor(c.count / max, theme),
    updateTriggers: { getFillColor: [theme, max] },
  })
}

export function selectedShopsLayer(shops: readonly Shop[], theme: 'light' | 'dark') {
  return new ScatterplotLayer<Shop>({
    id: 'selected-shops',
    data: shops.filter((s) => s.location),
    getPosition: (s) => [s.location?.lng ?? 0, s.location?.lat ?? 0],
    radiusUnits: 'pixels',
    getRadius: 8,
    filled: false,
    stroked: true,
    lineWidthUnits: 'pixels',
    getLineWidth: 2.5,
    getLineColor: theme === 'dark' ? WHITE : [15, 30, 35, 255],
    updateTriggers: { getLineColor: theme },
  })
}

/** Text for the map tooltip, for any layer above. */
export function describePick(
  info: PickingInfo,
  text: { shops: (n: number) => string; shop: (importance: string) => string },
): string | null {
  const object = info.object as
    | (Partial<HexCell> & Partial<TileFeature<ShopTileProps & Partial<TerritoryTileProps>>>)
    | null
    | undefined
  if (!object) return null
  if (object.count !== undefined) return text.shops(object.count)
  const p = object.properties
  if (p?.cluster) return text.shops(p.point_count ?? 1)
  if (p?.importance) return text.shop(p.importance)
  return p?.name ?? null
}
