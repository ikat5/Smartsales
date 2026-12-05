import { http as mock, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { useConnectivity } from '@/shared/state/connectivity'
import { ApiError, http, NetworkError, setAccessToken, setSessionExpiredHandler } from '../http'

const server = setupServer()
const api = (path: string) => `*/api/v1${path}`

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => setAccessToken('old'))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

it('refreshes once for parallel 401s and retries each request with the new token', async () => {
  const refresh = vi.fn()
  server.use(
    mock.post(api('/auth/refresh'), () => {
      refresh()
      return HttpResponse.json({ accessToken: 'new', expiresIn: 900 })
    }),
    mock.get(api('/plans/:id'), ({ request, params }) =>
      request.headers.get('Authorization') === 'Bearer new'
        ? HttpResponse.json({ id: params.id })
        : HttpResponse.json({ title: 'Signed out' }, { status: 401 }),
    ),
  )
  await expect(Promise.all([http('/plans/1'), http('/plans/2')])).resolves.toEqual([
    { id: '1' },
    { id: '2' },
  ])
  expect(refresh).toHaveBeenCalledTimes(1)
})

it('ends the session when the refresh cookie is rejected', async () => {
  const expired = vi.fn()
  setSessionExpiredHandler(expired)
  server.use(
    mock.post(api('/auth/refresh'), () =>
      HttpResponse.json({ title: 'Signed out' }, { status: 401 }),
    ),
    mock.get(api('/plans'), () => HttpResponse.json({ title: 'Signed out' }, { status: 401 })),
  )
  await expect(http('/plans')).rejects.toMatchObject({ status: 401 })
  expect(expired).toHaveBeenCalledTimes(1)
})

it('turns problem+json into ApiError and survives a non-JSON error body', async () => {
  server.use(
    mock.get(api('/a'), () =>
      HttpResponse.json(
        {
          status: 422,
          title: 'Bad',
          detail: 'Too short',
          errors: [{ field: 'reason', message: 'Short' }],
          traceId: 't1',
        },
        { status: 422 },
      ),
    ),
    mock.get(
      api('/b'),
      () => new HttpResponse('<html>', { status: 502, statusText: 'Bad Gateway' }),
    ),
  )
  const error = await http('/a').catch((e: unknown) => e)
  expect(error).toBeInstanceOf(ApiError)
  expect(error).toMatchObject({
    status: 422,
    message: 'Too short',
    traceId: 't1',
    errors: [{ field: 'reason', message: 'Short' }],
  })
  await expect(http('/b')).rejects.toMatchObject({ status: 502, title: 'Bad Gateway' })
})

it('sends the remembered ETag when changing a resource or running an action on it', async () => {
  const seen: (string | null)[] = []
  server.use(
    mock.get(api('/territories/:id'), () => HttpResponse.json({}, { headers: { ETag: '"v3"' } })),
    mock.patch(api('/territories/:id'), ({ request }) => {
      seen.push(request.headers.get('If-Match'))
      return new HttpResponse(null, { status: 204 })
    }),
    mock.post(api('/territories/:id/lock'), ({ request }) => {
      seen.push(request.headers.get('If-Match'))
      return new HttpResponse(null, { status: 204 })
    }),
  )
  await http('/territories/7')
  await http('/territories/7', { method: 'PATCH' })
  await http('/territories/7/lock', { method: 'POST', headers: { 'If-Match': '"explicit"' } })
  await http('/territories/8', { method: 'PATCH' })
  expect(seen).toEqual(['"v3"', '"explicit"', null])
})

it('reports an unreachable server separately from an API error', async () => {
  server.use(mock.get(api('/plans'), () => HttpResponse.error()))
  await expect(http('/plans')).rejects.toBeInstanceOf(NetworkError)
  expect(useConnectivity.getState().reachable).toBe(false)
})
