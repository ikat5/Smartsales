import { useQuery } from '@tanstack/react-query'
import { getOverviewQueryOptions } from '@/shared/api/generated/backend/endpoints/views/views'
import { tq } from '@/shared/api/query'

export const useOverview = () => useQuery(tq(getOverviewQueryOptions()))
