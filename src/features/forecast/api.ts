import { useQuery } from '@tanstack/react-query'
import {
  getGetForecastQueryOptions,
  getListForecastScenariosQueryOptions,
  getListForecastsQueryOptions,
  useRunForecast,
} from '@/shared/api/generated/endpoints/forecasts/forecasts'
import { tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'
import type { ForecastSearch } from './model'

export { useRunForecast }

export const useForecasts = ({ q, category, confidence }: ForecastSearch) =>
  usePagedRows((page) =>
    tq(getListForecastsQueryOptions({ q, category, confidence, page, pageSize: PAGE_SIZE })),
  )

export const useForecast = (productId: string) =>
  useQuery(tq(getGetForecastQueryOptions(productId)))

export const useScenarios = () => useQuery(tq(getListForecastScenariosQueryOptions()))
