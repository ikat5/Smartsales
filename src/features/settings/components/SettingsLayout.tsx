import { Link, Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/shared/components/PageHeader'
import { SECTIONS } from '../model'

export function SettingsLayout() {
  const { t } = useTranslation('settings')
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={t('title')} />
      <nav aria-label={t('title')} className="mb-4 flex shrink-0 gap-1 overflow-x-auto border-b">
        {SECTIONS.map((s) => (
          <Link
            key={s}
            to={`/settings/${s}`}
            className="-mb-px border-b-2 border-transparent px-3 py-2 whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[status=active]:border-primary data-[status=active]:font-medium data-[status=active]:text-foreground"
          >
            {t(`section.${s}`)}
          </Link>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}
