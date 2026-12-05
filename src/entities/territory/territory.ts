import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import {
  getListSalesmenQueryOptions,
  getListTerritoriesQueryOptions,
} from '@/shared/api/generated/endpoints/territories/territories'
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
