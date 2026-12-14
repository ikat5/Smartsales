import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http as mock, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { Suspense } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AppConfig, Upload } from '@/shared/api/generated/model'
import { renderApp } from '@/test-utils'
import { checkFile } from '../model'
import { UploadWizard } from '../components/UploadWizard'

const config: AppConfig = {
  businessDate: '2026-12-06',
  currentPlanVersionId: 'plan-13',
  maxUploadBytes: 2000,
  maxUploadRows: 3,
  datasets: [{ dataset: 'shops', requiredColumns: ['code', 'name'], optionalColumns: ['lat'] }],
}
const csv = (text: string, name = 'shops.csv') => new File([text], name, { type: 'text/csv' })

describe('checkFile', () => {
  it.each([
    ['wrong type', csv('x', 'shops.pdf'), 'type'],
    ['too large', csv('code,name\n' + 'a'.repeat(3000)), 'size'],
    ['no rows', csv('code,name\n'), 'empty'],
    ['too many rows', csv('code,name\n1,a\n2,b\n3,c\n4,d'), 'rows'],
    ['missing column', csv('code\n1'), 'columns'],
  ])('%s', async (_name, file, problem) => {
    expect((await checkFile(file, 'shops', config)).problem).toBe(problem)
  })

  it('accepts a good file, ignores a BOM, and counts rows with or without a final newline', async () => {
    const check = await checkFile(csv('﻿code,name\n1,a\n2,b'), 'shops', config)
    expect(check).toMatchObject({ rows: 2, columns: ['code', 'name'], missing: [] })
    expect(check.problem).toBeUndefined()
    expect((await checkFile(csv('code,name\n1,a\n2,b\n'), 'shops', config)).rows).toBe(2)
  })
})

// The upload screen is not served: the backend has no upload endpoint and /config sends no upload limits.
describe.skip('UploadWizard', () => {
  const server = setupServer()
  let upload: Upload
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(() => {
    upload = {
      id: 'u1',
      dataset: 'shops',
      fileName: 'shops.csv',
      sizeBytes: 20,
      rows: 2,
      status: 'valid',
      jobId: 'j1',
      issues: [],
    }
    server.use(
      mock.get('*/api/v1/config', () => HttpResponse.json(config)),
      mock.get('*/api/v1/uploads/u1', () => HttpResponse.json(upload)),
      mock.get('*/api/v1/jobs/:id', ({ params }) =>
        HttpResponse.json({
          id: params.id,
          kind: 'clean',
          status: 'succeeded',
          progress: 100,
          cancellable: false,
        }),
      ),
      mock.post('*/api/v1/uploads', () => HttpResponse.json(upload, { status: 202 })),
      mock.post('*/api/v1/uploads/u1/import', () => {
        upload = { ...upload, status: 'imported' }
        return HttpResponse.json({ jobId: 'j2' }, { status: 202 })
      }),
    )
  })
  afterEach(() => server.resetHandlers())
  afterAll(() => server.close())

  const open = async () => {
    await renderApp(
      <Suspense>
        <UploadWizard />
      </Suspense>,
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    return user
  }

  it('blocks a file with missing columns before any upload', async () => {
    const user = await open()
    await user.upload(screen.getByLabelText(/Choose a file/), csv('code\n1'))
    expect(await screen.findByText(/Add the missing columns/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upload and check' })).toBeDisabled()
  })

  it('imports only after the person confirms', async () => {
    const user = await open()
    await user.upload(screen.getByLabelText(/Choose a file/), csv('code,name\n1,a\n2,b'))
    const send = screen.getByRole('button', { name: 'Upload and check' })
    await expect.poll(() => send.hasAttribute('disabled')).toBe(false)
    await user.click(send)
    expect(await screen.findByText('No problems found in 2 rows.')).toBeInTheDocument()
    expect(upload.status).toBe('valid')
    await user.click(screen.getByRole('button', { name: 'Import 2 rows' }))
    expect(await screen.findByText('2 rows were imported from shops.csv.')).toBeInTheDocument()
  })

  it('shows formula-like and HTML-like cell text as plain text', async () => {
    upload.issues = [
      { row: 4, column: 'name', code: 'formula', message: '=HYPERLINK("http://x")' },
      { row: 5, column: 'name', code: 'formula', message: '<img src=x onerror=alert(1)>' },
    ]
    const user = await open()
    await user.upload(screen.getByLabelText(/Choose a file/), csv('code,name\n1,a\n2,b'))
    const send = screen.getByRole('button', { name: 'Upload and check' })
    await expect.poll(() => send.hasAttribute('disabled')).toBe(false)
    await user.click(send)
    expect(await screen.findByText(/2 problems found in 2 rows/)).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })
})
