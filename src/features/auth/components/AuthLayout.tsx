import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { HexField } from './HexField'
import { LanguageToggle } from '@/entities/session/LanguageToggle'

export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between px-5 py-4">
          <span className="flex items-center gap-2 font-semibold">
            <img src="/favicon.svg" alt="" className="size-6" />
            {t('appName')}
          </span>
          <LanguageToggle />
        </header>
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-20">
          <h1 className="text-[28px] leading-tight font-semibold">{title}</h1>
          <p className="mt-1 mb-6 text-muted-foreground">{description}</p>
          {children}
        </main>
      </div>
      <div className="relative hidden overflow-hidden border-l bg-accent/40 lg:block">
        <HexField />
      </div>
    </div>
  )
}
