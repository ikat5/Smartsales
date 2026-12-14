import { useQuery, useQueries } from '@tanstack/react-query'
import {
  getGetDriversQueryOptions,
  getGetLeaderboardQueryOptions,
  getGetMapQueryOptions,
  getListForecastsQueryOptions,
  useRunForecast as useRunForecastMutation,
} from '@/shared/api/generated/backend/endpoints/forecasts/forecasts'
import { tq } from '@/shared/api/query'
import { useJobTray } from '@/entities/job/job'
import { byMonth, SCENARIOS, type Scenario } from './model'

// One product over all districts and both horizons is about 130 rows; 500 is the backend limit.
const ALL = 500

const rowsOptions = (product: number, district: string | undefined, scenario: Scenario) =>
  tq(getListForecastsQueryOptions({ product, district, scenario, pageSize: ALL }))

export const useForecastRows = (
  product: number,
  district: string | undefined,
  scenario: Scenario,
) => useQuery(rowsOptions(product, district, scenario))

export const useScenarioTotals = (product: number, district: string | undefined) =>
  useQueries({
    queries: SCENARIOS.map((s) => ({
      ...rowsOptions(product, district, s),
      select: (page: { items: Parameters<typeof byMonth>[0] }) => byMonth(page.items),
    })),
  })

export const useLeaderboard = () => useQuery(tq(getGetLeaderboardQueryOptions()))

export const useDistrictMap = (product: number, month: string | undefined, scenario: Scenario) =>
  useQuery({
    ...tq(getGetMapQueryOptions({ product, month: month ?? '', scenario })),
    enabled: month !== undefined,
  })

export const useDrivers = (
  product: number,
  district: string | undefined,
  month: string | undefined,
  scenario: Scenario,
) =>
  useQuery({
    ...tq(
      getGetDriversQueryOptions({
        product,
        district: district ?? '',
        month: month ?? '',
        scenario,
      }),
    ),
    enabled: district !== undefined && month !== undefined,
  })

export function useRunForecast() {
  const track = useJobTray((s) => s.track)
  return useRunForecastMutation({ mutation: { onSuccess: ({ jobId }) => track(jobId) } })
}
