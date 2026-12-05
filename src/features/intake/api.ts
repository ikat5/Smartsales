import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getGetCoverageQueryOptions,
  getListManualQueueQueryOptions,
} from '@/shared/api/generated/endpoints/coverage/coverage'
import { useSetShopLocation as useSetShopLocationMutation } from '@/shared/api/generated/endpoints/shops/shops'
import {
  getGetUploadQueryOptions,
  getListUploadsQueryOptions,
  useImportUpload as useImportUploadMutation,
} from '@/shared/api/generated/endpoints/uploads/uploads'
import type { Dataset, Upload } from '@/shared/api/generated/model'
import { uploadWithProgress } from '@/shared/api/http'
import { invalidatePaths, tq } from '@/shared/api/query'
import { PAGE_SIZE, usePagedRows } from '@/shared/table/usePagedRows'
import type { QueueSearch } from './model'

export const useUploads = () =>
  usePagedRows((page) => tq(getListUploadsQueryOptions({ page, pageSize: PAGE_SIZE })))

export const useUpload = (id: string | undefined) =>
  useQuery({
    ...tq(getGetUploadQueryOptions(id ?? '')),
    enabled: id !== undefined,
    refetchInterval: ({ state }) => (state.data?.status === 'validating' ? 1500 : false),
  })

interface CreateUpload {
  dataset: Dataset
  file: File
  onProgress: (fraction: number) => void
  signal: AbortSignal
}

export function useCreateUpload() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ dataset, file, onProgress, signal }: CreateUpload) => {
      const form = new FormData()
      form.set('dataset', dataset)
      form.set('file', file)
      return uploadWithProgress<Upload>('/uploads', form, onProgress, signal)
    },
    onSuccess: () => invalidatePaths(client, '/uploads'),
    meta: { errors: 'inline' },
  })
}

export function useImportUpload() {
  const client = useQueryClient()
  return useImportUploadMutation({
    mutation: { onSuccess: () => invalidatePaths(client, '/uploads') },
  })
}

export const useCoverage = () => useQuery(tq(getGetCoverageQueryOptions()))

export const useManualQueue = (filters: QueueSearch) =>
  usePagedRows((page) =>
    tq(getListManualQueueQueryOptions({ ...filters, page, pageSize: PAGE_SIZE })),
  )

export function useSetShopLocation() {
  const client = useQueryClient()
  return useSetShopLocationMutation({
    mutation: { onSuccess: () => invalidatePaths(client, '/manual-queue', '/coverage', '/shops') },
  })
}
