import type { Map as MapLibreMap } from 'maplibre-gl'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Shop, Territory } from '@/shared/api/generated/model'
import { env } from '@/shared/config/env'
import { DISTRICTS } from '@/shared/geo/districts'
import { useFormat } from '@/shared/i18n/useFormat'
import { densityRamp } from '@/shared/map/colors'
import {
  describePick,
  hexLayer,
  selectedShopsLayer,
  shopTilesLayer,
  territoryTilesLayer,
  TILE_ZOOM,
  type ShopTileFilters,
} from '@/shared/map/layers'
import type { Ring } from '@/shared/map/LassoTool'
import { BANGLADESH, MapCanvas, type Bounds } from '@/shared/map/MapCanvas'
import { useTileRevision } from '@/shared/map/revision'
import { usePrefs } from '@/shared/state/prefs'
import { useShopHexes } from '../api'

export type MapLayerKey = 'borders' | 'shops' | 'labels'

export interface TerritoryMapProps {
  territories: readonly Territory[]
  selectedId?: string
  filters: ShopTileFilters
  shown: Record<MapLayerKey, boolean>
  highlighted: readonly Shop[]
  onTerritory: (id: string) => void
  onShop: (id: string) => void
  lasso?: { onFinish: (ring: Ring) => void; onCancel: () => void }
}

const HEX_FINE_ZOOM = 7.2
const LABEL_ZOOM = 7.6
// Keep the country view readable; add the remaining district names at closer zooms.
const DIVISION_CENTRES = DISTRICTS.filter((d) => d.name === d.division)

export default function TerritoryMap({
  territories,
  selectedId,
  filters,
  shown,
  highlighted,
  onTerritory,
  onShop,
  lasso,
}: TerritoryMapProps) {
  const { t } = useTranslation(['territories', 'common'])
  const f = useFormat()
  const theme = usePrefs((s) => s.theme)
  const revision = useTileRevision((s) => s.revision)
  const [zoom, setZoom] = useState(6)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const showTiles = zoom >= TILE_ZOOM
  const hexes = useShopHexes(zoom < HEX_FINE_ZOOM ? 4 : 5, filters, !showTiles && shown.shops)

  const colorOf = useMemo(() => {
    const colors = new Map(territories.map((x) => [x.id, x.color]))
    return (id: string) => colors.get(id)
  }, [territories])

  const layers = useMemo(
    () => [
      hexLayer(hexes.data ?? [], theme, !showTiles && shown.shops),
      shown.borders &&
        territoryTilesLayer({ colorOf, selectedId, revision, onSelect: onTerritory }),
      shopTilesLayer({
        filters,
        colorOf,
        focusTerritoryId: selectedId,
        revision,
        visible: showTiles && shown.shops,
        formatCount: f.number,
        onShop,
        onCluster: (center) => map?.easeTo({ center, zoom: map.getZoom() + 2 }),
      }),
      selectedShopsLayer(highlighted, theme),
    ],
    [
      hexes.data,
      theme,
      showTiles,
      shown.shops,
      shown.borders,
      colorOf,
      selectedId,
      revision,
      onTerritory,
      filters,
      f,
      onShop,
      highlighted,
      map,
    ],
  )

  const bounds =
    (territories.find((x) => x.id === selectedId)?.bbox as Bounds | undefined) ?? BANGLADESH
  const detailedLabels = zoom >= LABEL_ZOOM
  const labels = useMemo(
    () =>
      shown.labels
        ? (detailedLabels ? DISTRICTS : DIVISION_CENTRES).map((d) => ({
            id: d.name,
            text: f.district(d.name),
            lng: d.center[0],
            lat: d.center[1],
          }))
        : [],
    [shown.labels, detailedLabels, f],
  )

  return (
    <MapCanvas
      label={t('mapLabel')}
      basemap="streets"
      layers={layers}
      bounds={bounds}
      labels={labels}
      onZoom={setZoom}
      onReady={setMap}
      lasso={lasso}
      tooltip={(info) =>
        describePick(info, {
          shops: (n) => t('common:map.shops', { n: f.number(n) }),
          shop: (importance) => t(`common:importance.${importance as 'A'}`),
        })
      }
    >
      {env.apiMode === 'mock' && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 max-w-[calc(100%-4rem)] rounded-md border bg-card/95 px-2.5 py-1.5 text-xs shadow-sm">
          {t('demoMap')}
        </div>
      )}
      {!showTiles && shown.shops && (
        <div className="absolute bottom-14 left-3 z-10 rounded-md border bg-card px-2.5 py-1.5 text-xs sm:bottom-3">
          <p className="mb-1 font-medium">{t('densityLegend')}</p>
          <div className="flex items-center gap-1.5">
            {t('common:map.fewer')}
            <span aria-hidden className="flex">
              {densityRamp(theme).map((c) => (
                <span key={c} className="h-2.5 w-5" style={{ background: c }} />
              ))}
            </span>
            {t('common:map.more')}
          </div>
        </div>
      )}
    </MapCanvas>
  )
}
