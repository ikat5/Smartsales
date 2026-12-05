import { keepPreviousData, useQueries, useQuery, type UseQueryOptions } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

interface Page {
  items: unknown[]
  total: number
}

export const PAGE_SIZE = 100

/** The table's rows: how many exist, and whichever of them are loaded. */
export interface RowSource<T> {
  total: number
  getRow: (index: number) => T | undefined
  onRangeChange?: (first: number, last: number) => void
}

/** Loads only the pages behind the visible rows, so a list of any length scrolls like a local one. */
export function usePagedRows<P extends Page, E>(
  pageOptions: (page: number) => UseQueryOptions<P, E, P>,
) {
  const [[from, to], setPages] = useState<[number, number]>([1, 1])
  const first = useQuery({ ...pageOptions(1), placeholderData: keepPreviousData })
  const numbers = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const pages = useQueries({ queries: numbers.map((n) => pageOptions(n)) })

  const onRangeChange = useCallback((firstRow: number, lastRow: number) => {
    const next: [number, number] = [
      Math.floor(firstRow / PAGE_SIZE) + 1,
      Math.floor(Math.max(firstRow, lastRow) / PAGE_SIZE) + 1,
    ]
    setPages((prev) => (prev[0] === next[0] && prev[1] === next[1] ? prev : next))
  }, [])

  const source: RowSource<P['items'][number]> = {
    total: first.data?.total ?? 0,
    getRow: (index) => {
      const page = Math.floor(index / PAGE_SIZE) + 1
      const data = pages[page - from]?.data ?? (page === 1 ? first.data : undefined)
      return data?.items[index % PAGE_SIZE]
    },
    onRangeChange,
  }
  return { query: first, source }
}

export const localRows = <T>(rows: readonly T[]): RowSource<T> => ({
  total: rows.length,
  getRow: (i) => rows[i],
})
