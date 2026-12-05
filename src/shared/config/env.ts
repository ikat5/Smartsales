export type ApiMode = 'mock' | 'real' | 'hybrid'

interface RawEnv {
  VITE_API_MODE?: string
  VITE_REAL_DOMAINS?: string
  VITE_API_BASE_URL?: string
  VITE_TILES_URL?: string
}

export function parseEnv(raw: RawEnv) {
  const apiMode = raw.VITE_API_MODE ?? 'mock'
  if (apiMode !== 'mock' && apiMode !== 'real' && apiMode !== 'hybrid') {
    throw new Error(`VITE_API_MODE must be mock, real or hybrid (got "${apiMode}")`)
  }
  return {
    apiMode: apiMode,
    realDomains: (raw.VITE_REAL_DOMAINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    apiBaseUrl: (raw.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, ''),
    tilesUrl: (raw.VITE_TILES_URL ?? '/tiles').replace(/\/$/, ''),
  }
}

export const env = parseEnv(import.meta.env as RawEnv)
