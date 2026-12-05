import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import i18n from 'i18next'
import type { ReactElement } from 'react'
import { initReactI18next } from 'react-i18next'
import type { Locale } from '@/shared/api/generated/model'
import { usePrefs } from '@/shared/state/prefs'
import { TooltipProvider } from '@/shared/ui/tooltip'

const files = import.meta.glob<Record<string, unknown>>('../public/locales/*/*.json', {
  eager: true,
  import: 'default',
})

export function localeResources() {
  const resources: Record<string, Record<string, Record<string, unknown>>> = {}
  for (const [path, content] of Object.entries(files)) {
    const [, language = '', namespace = ''] = /locales\/(\w+)\/(\w+)\.json$/.exec(path) ?? []
    ;(resources[language] ??= {})[namespace] = content
  }
  return resources
}

/** Renders with the real locale files, so a missing key fails a test instead of a customer. */
export async function renderApp(ui: ReactElement, language: Locale = 'en') {
  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      resources: localeResources(),
      lng: language,
      fallbackLng: false,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    })
  }
  await i18n.changeLanguage(language)
  usePrefs.setState({ digits: language === 'bn' ? 'beng' : 'latn' })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  )
}
