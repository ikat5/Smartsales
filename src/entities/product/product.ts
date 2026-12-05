import { useQueries, useQuery } from '@tanstack/react-query'
import { getListProductsQueryOptions } from '@/shared/api/generated/endpoints/forecasts/forecasts'
import { tq } from '@/shared/api/query'

const SIZE = 200
const page = (n: number) => tq(getListProductsQueryOptions({ page: n, pageSize: SIZE }))

/** The whole catalogue: a few hundred products that other pages look up by id. */
export function useProducts() {
  const first = useQuery(page(1))
  const pages = Math.ceil((first.data?.total ?? 0) / SIZE)
  const rest = useQueries({
    queries: Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 2)),
  })
  const products = [first, ...rest].flatMap((q) => q.data?.items ?? [])
  return { products, categories: [...new Set(products.map((p) => p.category))].sort() }
}
