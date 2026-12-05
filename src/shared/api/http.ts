import { env } from '@/shared/config/env'
import { useConnectivity } from '@/shared/state/connectivity'
import type { AccessToken, Problem } from './generated/model'

/** Error type used by the generated hooks. Orval passes the problem schema, which ApiError already carries. */
export type ErrorType<_Problem> = ApiError | NetworkError

export class ApiError extends Error {
  readonly status: number
  readonly title: string
  readonly detail?: string
  readonly errors: { field: string; message: string }[]
  readonly traceId?: string

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title)
    this.name = 'ApiError'
    this.status = problem.status
    this.title = problem.title
    this.detail = problem.detail
    this.errors = problem.errors ?? []
    this.traceId = problem.traceId
  }
}

export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('Network request failed', { cause })
    this.name = 'NetworkError'
  }
}

/** Set by the service worker (vite.config.ts) on answers from its cache, so old data is never shown as new. */
const SAVED_AT_HEADER = 'X-Saved-At'

let accessToken: string | null = null
let refreshing: Promise<void> | null = null
let onSessionExpired = () => {}
const etags = new Map<string, string>()

export function setAccessToken(token: string | null) {
  accessToken = token
  if (token === null) etags.clear()
}

export const getAccessToken = () => accessToken

export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler
}

const pathOf = (url: string) => url.split('?')[0] ?? url

/** An action such as POST /plans/7/publish changes /plans/7, so it inherits that resource's ETag. */
function etagFor(path: string): string | undefined {
  for (let p = path; p.length > 1; p = p.slice(0, p.lastIndexOf('/'))) {
    const etag = etags.get(p)
    if (etag) return etag
  }
  return undefined
}

async function toError(response: Response): Promise<ApiError> {
  const fallback: Problem = { status: response.status, title: response.statusText || 'Error' }
  try {
    const body = (await response.json()) as Partial<Problem> | null
    return new ApiError({ ...fallback, ...body, status: response.status })
  } catch {
    return new ApiError(fallback)
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  const method = init.method ?? 'GET'
  if (method !== 'GET' && !headers.has('If-Match')) {
    const etag = etagFor(pathOf(url))
    if (etag) headers.set('If-Match', etag)
  }
  try {
    const response = await fetch(env.apiBaseUrl + url, { ...init, headers, credentials: 'include' })
    const savedAt = response.headers.get(SAVED_AT_HEADER)
    if (savedAt) useConnectivity.getState().setServedFromCache(savedAt)
    else useConnectivity.getState().setReachable(true)
    const etag = response.headers.get('ETag')
    if (etag && response.ok) etags.set(pathOf(url), etag)
    return response
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    useConnectivity.getState().setReachable(false)
    throw new NetworkError(error)
  }
}

/** Concurrent 401s share one refresh call, because the refresh cookie rotates on use. */
export function refreshAccessToken(): Promise<void> {
  refreshing ??= (async () => {
    const response = await send('/auth/refresh', { method: 'POST' })
    if (!response.ok) throw await toError(response)
    accessToken = ((await response.json()) as AccessToken).accessToken
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

async function recoverSession(): Promise<void> {
  try {
    await refreshAccessToken()
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      setAccessToken(null)
      onSessionExpired()
    }
    throw error
  }
}

const isAuthExchange = (url: string) => url === '/auth/login' || url === '/auth/refresh'

export async function http<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response = await send(url, init)
  if (response.status === 401 && !isAuthExchange(url)) {
    await recoverSession()
    response = await send(url, init)
  }
  if (!response.ok) throw await toError(response)
  if (response.status === 204) return undefined as T
  const isJson = response.headers.get('Content-Type')?.includes('json')
  return (isJson ? await response.json() : await response.text()) as T
}

/** fetch() cannot report upload progress, so multipart uploads use XMLHttpRequest. */
export async function uploadWithProgress<T>(
  url: string,
  body: FormData,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  const attempt = () =>
    new Promise<Response>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', env.apiBaseUrl + url)
      xhr.withCredentials = true
      if (accessToken) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`)
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
      xhr.onload = () =>
        resolve(new Response(xhr.responseText, { status: xhr.status, statusText: xhr.statusText }))
      xhr.onerror = () => reject(new NetworkError('upload failed'))
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'))
      signal?.addEventListener('abort', () => xhr.abort(), { once: true })
      xhr.send(body)
    })
  let response = await attempt()
  if (response.status === 401) {
    await recoverSession()
    response = await attempt()
  }
  if (!response.ok) throw await toError(response)
  return (await response.json()) as T
}

/** Map tiles come from their own server, but use the same token and the same single refresh. */
export async function fetchTile(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const attempt = () =>
    fetch(url, { signal, headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} })
  let response = await attempt()
  if (response.status === 401) {
    await recoverSession()
    response = await attempt()
  }
  if (!response.ok) throw await toError(response)
  return response.arrayBuffer()
}
