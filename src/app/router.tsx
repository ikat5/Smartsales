import { createRouter, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { queryClient } from '@/shared/api/query-client'
import { EmptyState, ErrorState, SkeletonRows } from '@/shared/components/states'
import { routeTree } from '@/routeTree.gen'

function Pending() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('loading')} className="py-2">
      <SkeletonRows />
    </div>
  )
}

function HomeLink() {
  const { t } = useTranslation()
  return (
    <p className="text-center">
      <Link to="/" className="text-primary underline underline-offset-4">
        {t('error.goHome')}
      </Link>
    </p>
  )
}

function NotFound() {
  const { t } = useTranslation()
  return (
    <>
      <EmptyState title={t('error.notFoundTitle')}>{t('error.notFound')}</EmptyState>
      <HomeLink />
    </>
  )
}

function RouteError({ error }: { error: unknown }) {
  return (
    <>
      <ErrorState error={error} onRetry={() => void router.invalidate()} />
      <HomeLink />
    </>
  )
}

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  defaultPendingComponent: Pending,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: RouteError,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
