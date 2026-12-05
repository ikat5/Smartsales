import { setupWorker } from 'msw/browser'
import { env } from '@/shared/config/env'
import { handlersFor } from './handlers'
import { initScenario } from './scenarios'

export async function startMocks() {
  initScenario(window.location.search)
  const worker = setupWorker(...handlersFor(env.apiMode === 'hybrid' ? env.realDomains : []))
  await worker.start({ onUnhandledRequest: 'bypass', quiet: true })
}
