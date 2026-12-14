import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useJobTray } from '@/entities/job/job'
import {
  getFrontierQueryOptions,
  getListScenariosQueryOptions,
  getScenarioFlowsQueryOptions,
  getMontecarloQueryOptions,
  getTornadoQueryOptions,
  getWaterfallQueryOptions,
  getZonesQueryOptions,
  useRunScenarios as useRunScenariosMutation,
  useTopsis,
} from '@/shared/api/generated/backend/endpoints/network/network'
import {
  getListDatasetsQueryOptions,
  getListParametersQueryOptions,
  useUpdateParameter as useUpdateParameterMutation,
} from '@/shared/api/generated/backend/endpoints/platform/platform'
import {
  getLoadPlansQueryOptions,
  getTruckKpisQueryOptions,
  getTruckLanesQueryOptions,
  usePlanTrucks as usePlanTrucksMutation,
} from '@/shared/api/generated/backend/endpoints/trucks/trucks'
import { invalidatePaths, tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'

export type Kind = 'A' | 'B' | 'C'

export const useScenarios = () => useQuery(tq(getListScenariosQueryOptions()))

export interface Flow {
  geometry: { type: 'LineString'; coordinates: [number, number][] }
  properties: { tier: 'primary' | 'secondary'; volume: number; unit: string }
}

export const useFlows = (id: string | undefined) =>
  useQuery({
    ...tq(getScenarioFlowsQueryOptions(id ?? '')),
    enabled: id !== undefined,
    // The contract types this GeoJSON as a plain object.
    select: (fc) => fc as unknown as { features: Flow[] },
  })
export const useWaterfall = (kind: Kind) => useQuery(tq(getWaterfallQueryOptions({ kind })))
export const useTornado = (kind: Kind) => useQuery(tq(getTornadoQueryOptions({ kind })))
export const useMonteCarlo = () => useQuery(tq(getMontecarloQueryOptions()))
export const useFrontier = () => useQuery(tq(getFrontierQueryOptions()))
export const useZones = () => useQuery(tq(getZonesQueryOptions()))
export { useTopsis }

export const useTruckKpis = () => useQuery(tq(getTruckKpisQueryOptions()))
export const useLanes = (scenario: 'baseline' | 'plan') =>
  useQuery(tq(getTruckLanesQueryOptions({ scenario })))
export const useLoadPlans = () =>
  usePagedRows((page) => tq(getLoadPlansQueryOptions({ page, pageSize: PAGE_SIZE })))

export const useDatasets = () => useQuery(tq(getListDatasetsQueryOptions()))
export const useParameters = () => useQuery(tq(getListParametersQueryOptions()))

export function useUpdateParameter() {
  const client = useQueryClient()
  return useUpdateParameterMutation({
    mutation: {
      meta: { errors: 'inline' },
      onSuccess: () => invalidatePaths(client, '/parameters', '/audit'),
    },
  })
}

export function useRunScenarios() {
  const track = useJobTray((s) => s.track)
  return useRunScenariosMutation({ mutation: { onSuccess: ({ jobId }) => track(jobId) } })
}

export function usePlanTrucks() {
  const track = useJobTray((s) => s.track)
  return usePlanTrucksMutation({ mutation: { onSuccess: ({ jobId }) => track(jobId) } })
}
