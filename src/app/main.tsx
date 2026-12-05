import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { setSessionExpiredHandler } from '@/shared/api/http'
import { clearCache, queryClient, restoreCache } from '@/shared/api/query-client'
import { env } from '@/shared/config/env'
import { initI18n } from '@/shared/i18n'
import { usePrefs } from '@/shared/state/prefs'
import { Toaster } from '@/shared/ui/sonner'
import { TooltipProvider } from '@/shared/ui/tooltip'
import { router } from './router'
import './styles.css'

const applyTheme = (theme: 'light' | 'dark') =>
  document.documentElement.classList.toggle('dark', theme === 'dark')

async function start() {
  applyTheme(usePrefs.getState().theme)
  usePrefs.subscribe((s) => applyTheme(s.theme))

  if (env.apiMode !== 'real') {
    const { startMocks } = await import('@/mocks/browser')
    await startMocks()
  }
  await Promise.all([initI18n(), restoreCache()])
  // In mock and hybrid mode the mock worker owns this origin; only one worker can.
  if (env.apiMode === 'real') (await import('./pwa')).startPwa()

  setSessionExpiredHandler(() => {
    void clearCache()
    void router.navigate({
      to: '/login',
      search: { redirect: router.state.location.href, expired: true },
    })
  })

  const root = document.getElementById('root')
  if (!root) throw new Error('#root missing')
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Suspense>
            <RouterProvider router={router} />
          </Suspense>
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

void start()
