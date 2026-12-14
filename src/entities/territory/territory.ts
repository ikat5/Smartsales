import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import {
  getListSalesmenQueryOptions,
  getListTerritoriesQueryOptions,
} from '@/shared/api/generated/endpoints/territories/territories'
import {
  getListBeatsQueryOptions as listBeatsOptions,
  getListTerritoriesQueryOptions as listTerritoriesOptions,
} from '@/shared/api/generated/backend/endpoints/beats/beats'
import {
  getGetTerritoryQueryOptions as getTerritoryOptions,
  getListShopsQueryOptions as listShopsOptions,
} from '@/shared/api/generated/backend/endpoints/views/views'
import { tq } from '@/shared/api/query'

export const useTerritories = (planVersionId: string) =>
  useQuery(tq(getListTerritoriesQueryOptions({ planVersionId })))

export const useSalesmen = () => useQuery(tq(getListSalesmenQueryOptions()))

/** Looks things up by id; returns undefined until the list is loaded. */
export function useById<T extends { id: string }>(items: readonly T[] | undefined) {
  return useMemo(() => {
    const byId = new Map(items?.map((x) => [x.id, x]))
    return (id: string | undefined) => (id === undefined ? undefined : byId.get(id))
  }, [items])
}

const SHOP_PAGE = 200

/** Every shop of one territory (a few hundred), for maps and beat stops. */
export function useTerritoryShops(territory: string | undefined, total: number) {
  const pages = Math.ceil(total / SHOP_PAGE)
  const results = useQueries({
    queries: Array.from({ length: territory ? pages : 0 }, (_, i) =>
      tq(listShopsOptions({ territory, page: i + 1, pageSize: SHOP_PAGE })),
    ),
  })
  return {
    ready: results.every((r) => r.data),
    shops: results.flatMap((r) => r.data?.items ?? []),
  }
}

export const useTerritory = (id: string | undefined) =>
  useQuery({ ...tq(getTerritoryOptions(id ?? '')), enabled: id !== undefined })

// shortcut: first 200 territories (the backend page limit); fine for one demo district set.
export const useTerritoryList = (district?: string) =>
  useQuery({
    ...tq(listTerritoriesOptions({ district, pageSize: 200 })),
    select: (page) => page.items,
  })

/** One planned week: at most six working days, so one page. Sorted by date. */
export const useTerritoryWeek = (territory: string | undefined) =>
  useQuery({
    ...tq(listBeatsOptions({ territory, pageSize: 20 })),
    enabled: territory !== undefined,
    select: (page) => [...page.items].sort((a, b) => a.visitDate.localeCompare(b.visitDate)),
  })

/** Colours for the six working days, Saturday first, used on maps and day cards alike. */
export const DAY_COLORS = [
  '#2563eb',
  '#16a34a',
  '#ea580c',
  '#9333ea',
  '#db2777',
  '#0891b2',
] as const
