import { getListShopsQueryOptions } from '@/shared/api/generated/backend/endpoints/views/views'
import { tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'

export const useShopRows = (territory: string, q: string | undefined) =>
  usePagedRows((page) => tq(getListShopsQueryOptions({ territory, q, page, pageSize: PAGE_SIZE })))
