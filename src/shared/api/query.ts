import type { QueryClient, QueryKey } from '@tanstack/react-query'

let tenantId = 'none'

export function setQueryTenant(id: string) {
  tenantId = id
}

/** Prefixes generated query options with the tenant, so one tenant's cache can never answer for another. */
export function tq<O extends { queryKey: QueryKey }>(options: O): O {
  return { ...options, queryKey: [tenantId, ...options.queryKey] }
}

/** Invalidates every query whose API path starts with one of the prefixes. */
export function invalidatePaths(client: QueryClient, ...prefixes: string[]) {
  return client.invalidateQueries({
    predicate: ({ queryKey }) => {
      const path = queryKey[1]
      return typeof path === 'string' && prefixes.some((p) => path.startsWith(p))
    },
  })
}
