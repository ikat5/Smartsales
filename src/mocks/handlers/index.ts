import type { HttpHandler } from 'msw'
import { exportHandlers, reportHandlers, settingsHandlers } from './admin'
import { authHandlers } from './auth'
import { forecastHandlers, productionHandlers } from './forecasts'
import { configHandlers, meHandlers } from './me'
import { auditHandlers, jobHandlers, planHandlers } from './plans'
import { coverageHandlers, shopHandlers } from './shops'
import { targetHandlers } from './targets'
import { beatHandlers, territoryHandlers } from './territories'
import { tileHandlers } from './tiles'
import { uploadHandlers } from './uploads'

/** Keys are the OpenAPI tags, plus "tiles". VITE_REAL_DOMAINS uses the same names. */
const handlersByDomain: Record<string, HttpHandler[]> = {
  auth: authHandlers,
  me: meHandlers,
  config: configHandlers,
  uploads: uploadHandlers,
  coverage: coverageHandlers,
  shops: shopHandlers,
  territories: territoryHandlers,
  beats: beatHandlers,
  targets: targetHandlers,
  forecasts: forecastHandlers,
  production: productionHandlers,
  plans: planHandlers,
  audit: auditHandlers,
  jobs: jobHandlers,
  exports: exportHandlers,
  reports: reportHandlers,
  settings: settingsHandlers,
  tiles: tileHandlers,
}

export const DOMAINS = Object.keys(handlersByDomain)

export function handlersFor(realDomains: readonly string[]): HttpHandler[] {
  const unknown = realDomains.filter((d) => !DOMAINS.includes(d))
  if (unknown.length > 0)
    throw new Error(
      `Unknown VITE_REAL_DOMAINS: ${unknown.join(', ')}. Known: ${DOMAINS.join(', ')}`,
    )
  return DOMAINS.filter((d) => !realDomains.includes(d)).flatMap((d) => handlersByDomain[d] ?? [])
}
