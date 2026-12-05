import { z } from 'zod'
import {
  ManualQueueReason,
  type AppConfig,
  type Dataset,
  type UploadStatus,
} from '@/shared/api/generated/model'
import type { Tone } from '@/shared/components/StatusPill'

export const UPLOAD_TONE: Record<UploadStatus, Tone> = {
  uploaded: 'neutral',
  validating: 'info',
  invalid: 'danger',
  valid: 'warning',
  imported: 'success',
}

export const queueSearch = z.object({
  q: z.string().optional().catch(undefined),
  reason: z.enum(ManualQueueReason).optional().catch(undefined),
  district: z.string().optional().catch(undefined),
})
export type QueueSearch = z.infer<typeof queueSearch>

export type FileProblem = 'type' | 'size' | 'rows' | 'empty' | 'columns'

export interface FileCheck {
  problem?: FileProblem
  /** Undefined for Excel files, which are read on the server. */
  rows?: number
  columns?: string[]
  sample?: string[][]
  missing: string[]
}

const CHUNK = 4 * 1024 * 1024

/** Counts in chunks, so a large file never has to fit in memory. */
async function countLines(file: File): Promise<number> {
  let lines = 0
  let lastByte = 10
  for (let start = 0; start < file.size; start += CHUNK) {
    const bytes = new Uint8Array(await file.slice(start, start + CHUNK).arrayBuffer())
    for (const byte of bytes) if (byte === 10) lines++
    lastByte = bytes.at(-1) ?? lastByte
  }
  return lastByte === 10 ? lines : lines + 1
}

const PREVIEW_ROWS = 5

/** Catches what can be caught before spending a slow connection on the upload. The server checks everything again. */
export async function checkFile(
  file: File,
  dataset: Dataset,
  config: AppConfig,
): Promise<FileCheck> {
  if (!/\.(csv|xlsx)$/i.test(file.name)) return { problem: 'type', missing: [] }
  if (file.size > config.maxUploadBytes) return { problem: 'size', missing: [] }
  if (file.size === 0) return { problem: 'empty', missing: [] }
  if (/\.xlsx$/i.test(file.name)) return { missing: [] }

  const { default: Papa } = await import('papaparse')
  const head = await file.slice(0, 64 * 1024).text()
  const { data } = Papa.parse<string[]>(head.replace(/^\uFEFF/, ''), {
    preview: PREVIEW_ROWS + 1,
    skipEmptyLines: true,
  })
  const columns = (data[0] ?? []).map((c) => c.trim())
  const required = config.datasets.find((d) => d.dataset === dataset)?.requiredColumns ?? []
  const missing = required.filter((c) => !columns.includes(c))
  const rows = (await countLines(file)) - 1
  const problem =
    rows < 1
      ? 'empty'
      : rows > config.maxUploadRows
        ? 'rows'
        : missing.length > 0
          ? 'columns'
          : undefined
  return { ...(problem && { problem }), rows, columns, sample: data.slice(1), missing }
}
