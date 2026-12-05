import type { UseQueryResult } from '@tanstack/react-query'
import {
  CloudOffIcon,
  LockIcon,
  SearchXIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, NetworkError } from '@/shared/api/http'
import { ForbiddenError } from '@/shared/lib/rbac'
import { Button } from '@/shared/ui/button'
import { Skeleton } from '@/shared/ui/skeleton'

interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  children?: ReactNode
  action?: ReactNode
}

export function EmptyState({ icon: Icon = SearchXIcon, title, children, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <Icon aria-hidden className="size-7 text-muted-foreground" strokeWidth={1.5} />
      <h2 className="text-base font-semibold">{title}</h2>
      {children && <div className="max-w-prose text-muted-foreground">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

const isForbidden = (e: unknown) =>
  e instanceof ForbiddenError || (e instanceof ApiError && e.status === 403)
const isMissing = (e: unknown) => e instanceof ApiError && e.status === 404

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation()
  if (isForbidden(error)) {
    return (
      <EmptyState icon={LockIcon} title={t('error.forbiddenTitle')}>
        {t('error.forbidden')}
      </EmptyState>
    )
  }
  if (isMissing(error)) {
    return <EmptyState title={t('error.notFoundTitle')}>{t('error.notFound')}</EmptyState>
  }
  const offline = error instanceof NetworkError
  return (
    <div role="alert">
      <EmptyState
        icon={offline ? CloudOffIcon : TriangleAlertIcon}
        title={t('error.title')}
        action={
          onRetry && (
            <Button variant="outline" onClick={onRetry}>
              {t('retry')}
            </Button>
          )
        }
      >
        <p>
          {offline
            ? t('error.network')
            : error instanceof ApiError && error.status < 500
              ? error.message
              : t('error.generic')}
        </p>
        {error instanceof ApiError && error.traceId && (
          <p className="mt-1 text-xs">{t('error.trace', { id: error.traceId })}</p>
        )}
      </EmptyState>
    </div>
  )
}

interface QueryViewProps<T> {
  query: UseQueryResult<T, Error>
  skeleton?: ReactNode
  children: (data: T) => ReactNode
}

/** Saved data wins over an error, so a failed refresh never blanks a page that could still be read. */
export function QueryView<T>({ query, skeleton, children }: QueryViewProps<T>) {
  const { t } = useTranslation()
  if (query.data !== undefined) return children(query.data)
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  return (
    <div role="status" aria-label={t('loading')}>
      {skeleton ?? <SkeletonRows />}
    </div>
  )
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  )
}
