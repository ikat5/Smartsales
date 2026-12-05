import { expect, it } from 'vitest'
import { handlersFor, DOMAINS } from '@/mocks/handlers'
import { parseEnv } from '../env'

it('defaults to mocks', () => {
  expect(parseEnv({})).toEqual({
    apiMode: 'mock',
    realDomains: [],
    apiBaseUrl: '/api/v1',
    tilesUrl: '/tiles',
  })
})

it('rejects an unknown mode', () => {
  expect(() => parseEnv({ VITE_API_MODE: 'prod' })).toThrow(/VITE_API_MODE/)
})

it('serves only the domains that are not real yet in hybrid mode', () => {
  const { realDomains } = parseEnv({ VITE_API_MODE: 'hybrid', VITE_REAL_DOMAINS: 'targets, plans' })
  const paths = handlersFor(realDomains).map((h) => String(h.info.header))
  expect(paths.some((p) => p.includes('/api/v1/targets'))).toBe(false)
  expect(paths.some((p) => p.includes('/api/v1/plans'))).toBe(false)
  expect(paths.some((p) => p.includes('/api/v1/territories'))).toBe(true)
  expect(handlersFor(DOMAINS)).toHaveLength(0)
  expect(() => handlersFor(['target'])).toThrow(/Unknown VITE_REAL_DOMAINS/)
})
