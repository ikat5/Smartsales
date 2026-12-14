import { Link } from '@tanstack/react-router'
import { ConstructionIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/shared/components/states'

/**
 * A screen the backend does not serve yet. It is hidden from the menu; an old link lands here
 * instead of showing demo data as if it were real.
 */
export function NotServed() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={ConstructionIcon}
      title={t('notServed.title')}
      action={
        <Link to="/" className="text-primary hover:underline">
          {t('notServed.home')}
        </Link>
      }
    >
      {t('notServed.body')}
    </EmptyState>
  )
}
