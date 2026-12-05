import { useMutation, useQuery } from '@tanstack/react-query'
import {
  downloadExport,
  getListExportsQueryOptions,
  useCreateExport as useCreateExportMutation,
} from '@/shared/api/generated/endpoints/exports/exports'
import type { ExportRecord } from '@/shared/api/generated/model'
import { invalidatePaths, tq } from '@/shared/api/query'
import { queryClient } from '@/shared/api/query-client'
import { downloadText } from '@/shared/lib/csv'

export const useExports = () => useQuery(tq(getListExportsQueryOptions()))

export const useCreateExport = () =>
  useCreateExportMutation({
    mutation: { onSuccess: () => invalidatePaths(queryClient, '/exports', '/audit') },
  })

/** The file goes straight to disk and is never kept in the query cache. */
export const useDownloadExport = () =>
  useMutation({
    mutationFn: async (record: ExportRecord) => {
      const text = await downloadExport(record.id)
      downloadText(`smartsales-${record.kind}-${record.createdAt.slice(0, 10)}.csv`, text)
    },
  })
