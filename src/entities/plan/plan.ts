import { useQuery } from '@tanstack/react-query'
import { getListPlansQueryOptions } from '@/shared/api/generated/endpoints/plans/plans'
import { tq } from '@/shared/api/query'

export const usePlans = () => useQuery(tq(getListPlansQueryOptions()))
