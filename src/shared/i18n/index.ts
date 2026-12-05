import i18n, { type BackendModule } from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Locale } from '@/shared/api/generated/model'

const STORAGE_KEY = 'smartsales.language'

const localeFiles: BackendModule = {
  type: 'backend',
  init: () => {},
  read: (language, namespace, done) => {
    fetch(`/locales/${language}/${namespace}.json`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`Missing locale file ${language}/${namespace}`)
        done(null, (await r.json()) as Record<string, string>)
      })
      .catch((error: Error) => done(error, null))
  },
}

const applyDocumentLanguage = (language: string) => {
  document.documentElement.lang = language
}

export async function initI18n() {
  i18n.on('languageChanged', applyDocumentLanguage)
  await i18n
    .use(localeFiles)
    .use(initReactI18next)
    .init({
      lng: localStorage.getItem(STORAGE_KEY) ?? 'en',
      fallbackLng: 'en',
      supportedLngs: ['en', 'bn'],
      ns: ['common'],
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      react: { useSuspense: true },
    })
}

export const hasStoredLanguage = () => localStorage.getItem(STORAGE_KEY) !== null

export async function setLanguage(language: Locale) {
  localStorage.setItem(STORAGE_KEY, language)
  await i18n.changeLanguage(language)
}
