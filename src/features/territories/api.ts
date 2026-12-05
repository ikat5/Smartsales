import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAddToManualQueue as useAddToManualQueueMutation } from '@/shared/api/generated/endpoints/coverage/coverage'
import {
  getGetShopQueryOptions,
  getListShopHexesQueryOptions,
  getListShopsQueryOptions,
  useReassignShops as useReassignShopsMutation,
  useSelectShopsInPolygon,
} from '@/shared/api/generated/endpoints/shops/shops'
import {
  getGetBalanceScorecardQueryOptions,
  getGetTerritoryQueryOptions,
  getTerritory,
  updateTerritory,
  useRebalanceTerritories,
} from '@/shared/api/generated/endpoints/territories/territories'
import type { UpdateTerritoryRequest } from '@/shared/api/generated/model'
import { invalidatePaths, tq } from '@/shared/api/query'
import type { ShopTileFilters } from '@/shared/map/layers'
import { useTileRevision } from '@/shared/map/revision'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'
import type { TerritoryShopsSearch } from './model'

export { useRebalanceTerritories, useSelectShopsInPolygon }

export const useTerritory = (id: string) => useQuery(tq(getGetTerritoryQueryOptions(id)))

export const useBalance = (planVersionId: string) =>
  useQuery(tq(getGetBalanceScorecardQueryOptions({ planVersionId })))

export const useShop = (id: string) => useQuery(tq(getGetShopQueryOptions(id)))

export const useShopHexes = (resolution: number, filters: ShopTileFilters, enabled: boolean) =>
  useQuery({
    ...tq(getListShopHexesQueryOptions({ resolution, ...filters })),
    enabled,
    placeholderData: keepPreviousData,
    // Large and quick to fetch again, so it does not belong in the offline cache.
    meta: { persist: false },
  })

export const useTerritoryShops = (
  territoryId: string,
  { location, ...rest }: TerritoryShopsSearch,
) =>
  usePagedRows((page) =>
    tq(
      getListShopsQueryOptions({
        territoryId,
        locationStatus: location,
        ...rest,
        page,
        pageSize: PAGE_SIZE,
      }),
    ),
  )

const AFFECTED = ['/territories', '/shops', '/beats', '/targets', '/manual-queue']

function useShopsChanged() {
  const client = useQueryClient()
  const bump = useTileRevision((s) => s.bump)
  return () => {
    bump()
    return invalidatePaths(client, ...AFFECTED)
  }
}

export function useReassignShops() {
  const onSuccess = useShopsChanged()
  return useReassignShopsMutation({ mutation: { onSuccess } })
}

export function useAddToManualQueue() {
  const client = useQueryClient()
  return useAddToManualQueueMutation({
    mutation: { onSuccess: () => invalidatePaths(client, '/manual-queue') },
  })
}

interface UpdateTerritories {
  ids: readonly string[]
  change: UpdateTerritoryRequest
  /**
   * Reading a territory gives the HTTP client the ETag that guards the change. A page that already shows the
   * territory must keep the ETag it was drawn from, or a conflict would go unnoticed.
   */
  readFirst?: boolean
}

export function useUpdateTerritories() {
  const onSuccess = useShopsChanged()
  return useMutation({
    mutationFn: async ({ ids, change, readFirst }: UpdateTerritories) => {
      for (const id of ids) {
        if (readFirst) await getTerritory(id)
        await updateTerritory(id, change)
      }
    },
    onSuccess,
  })
}
