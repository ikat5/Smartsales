import Papa from 'papaparse'
import {
  getCreateUploadMockHandler,
  getGetUploadMockHandler,
  getImportUploadMockHandler,
  getListUploadsMockHandler,
} from '@/shared/api/generated/endpoints/uploads/uploads.msw'
import type { Dataset, Upload, UploadIssue } from '@/shared/api/generated/model'
import { DATASETS } from '../fixtures/datasets'
import { audit, db, nextId } from '../fixtures/db'
import { startJob } from '../lib/jobs'
import { guard, notFound, paginate, problem } from '../lib/respond'
import { scenarioIs } from '../scenarios'

const FORMULA = /^[=+\-@\t\r]/

/** Row numbers match the spreadsheet: the header is row 1. */
export function validateCsv(
  text: string,
  dataset: Dataset,
): { rows: number; schemaOk: boolean; issues: UploadIssue[] } {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: true,
  })
  const columns = parsed.meta.fields ?? []
  const required = DATASETS.find((d) => d.dataset === dataset)?.requiredColumns ?? []
  const missing = required.filter((c) => !columns.includes(c))
  if (missing.length > 0) {
    return {
      rows: parsed.data.length,
      schemaOk: false,
      issues: missing.map((column) => ({
        row: 1,
        column,
        code: 'missing_column',
        message: `Column "${column}" is required`,
      })),
    }
  }
  const issues: UploadIssue[] = []
  const seen = new Map<string, number>()
  const key = dataset === 'shops' ? 'code' : dataset === 'products' ? 'sku' : null
  parsed.data.forEach((row, i) => {
    const line = i + 2
    const add = (column: string, code: string, message: string) =>
      issues.push({ row: line, column, code, message })
    for (const c of required) if (!row[c]?.trim()) add(c, 'empty', 'Value is empty')
    for (const [c, v] of Object.entries(row)) {
      if (typeof v === 'string' && FORMULA.test(v) && !Number.isFinite(Number(v)))
        add(c, 'formula', `Looks like a formula and is kept as text: ${v}`)
    }
    if (row.lat && !(Number(row.lat) > 20 && Number(row.lat) < 27))
      add('lat', 'out_of_range', `Latitude ${row.lat} is outside Bangladesh`)
    if (row.lng && !(Number(row.lng) > 88 && Number(row.lng) < 93))
      add('lng', 'out_of_range', `Longitude ${row.lng} is outside Bangladesh`)
    if (row.quantity && !Number.isFinite(Number(row.quantity)))
      add('quantity', 'not_a_number', `"${row.quantity}" is not a number`)
    const id = key && row[key]
    if (key && id) {
      const first = seen.get(id)
      if (first) add(key, 'duplicate', `Same ${key} as row ${first}`)
      else seen.set(id, line)
    }
  })
  return { rows: parsed.data.length, schemaOk: true, issues }
}

function validate(upload: Upload, text: string | null) {
  const result =
    text === null ? { rows: 1200, schemaOk: true, issues: [] } : validateCsv(text, upload.dataset)
  upload.rows = result.rows
  upload.issues = result.issues
  if (scenarioIs('upload_bad_schema')) {
    result.schemaOk = false
    upload.issues = [
      { row: 1, column: 'code', code: 'missing_column', message: 'Column "code" is required' },
      {
        row: 1,
        column: 'district',
        code: 'missing_column',
        message: 'Column "district" is required',
      },
    ]
  }
  if (scenarioIs('upload_formula_injection')) {
    upload.issues = [
      {
        row: 4,
        column: 'name',
        code: 'formula',
        message:
          'Looks like a formula and is kept as text: =HYPERLINK("http://example.test","Click")',
      },
      {
        row: 9,
        column: 'name',
        code: 'formula',
        message: 'Looks like a formula and is kept as text: <img src=x onerror=alert(1)>',
      },
      {
        row: 12,
        column: 'district',
        code: 'formula',
        message: 'Looks like a formula and is kept as text: @SUM(1+1)*cmd',
      },
    ]
  }
  upload.status = result.schemaOk ? 'valid' : 'invalid'
}

const find = (id: string): Upload => {
  const upload = db.uploads.find((u) => u.id === id)
  if (!upload) throw notFound('Upload')
  return upload
}

export const uploadHandlers = [
  getListUploadsMockHandler(guard('data.view', ({ request }) => paginate(request, db.uploads))),
  getCreateUploadMockHandler(
    guard('data.upload', async ({ request }, user) => {
      const form = await request.formData()
      const file = form.get('file')
      const dataset = DATASETS.find((d) => d.dataset === form.get('dataset'))?.dataset
      if (!(file instanceof File) || !dataset)
        throw problem(422, 'Incomplete upload', 'Choose a dataset and a file.')
      if (!/\.(csv|xlsx)$/i.test(file.name))
        throw problem(415, 'File type not supported', 'Use a .csv or .xlsx file.')
      const text = /\.csv$/i.test(file.name) ? await file.text() : null
      const upload: Upload = {
        id: nextId('upl'),
        dataset,
        fileName: file.name,
        sizeBytes: file.size,
        status: 'validating',
        issues: [],
      }
      upload.jobId = startJob('clean', {
        resultRef: { type: 'upload', id: upload.id },
        onDone: () => validate(upload, text),
      }).jobId
      db.uploads.unshift(upload)
      audit(user, 'upload.create', 'upload', upload.id, { after: { fileName: file.name, dataset } })
      return { ...upload }
    }),
  ),
  getGetUploadMockHandler(guard('data.view', ({ params }) => find(params.id))),
  getImportUploadMockHandler(
    guard('data.upload', ({ params }, user) => {
      const upload = find(params.id)
      if (upload.status !== 'valid')
        throw problem(422, 'Cannot import', 'Only a validated file can be imported.')
      return startJob('import', {
        resultRef: { type: 'upload', id: upload.id },
        onDone: () => {
          upload.status = 'imported'
          audit(user, 'upload.import', 'upload', upload.id, { after: { rows: upload.rows } })
        },
      })
    }),
  ),
]
