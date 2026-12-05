import { useQuery } from '@tanstack/react-query'
import { getGetMyTodayQueryOptions } from '@/shared/api/generated/endpoints/me/me'
import { tq } from '@/shared/api/query'

export const useMyToday = () => useQuery(tq(getGetMyTodayQueryOptions()))
