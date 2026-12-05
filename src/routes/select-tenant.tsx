import { createFileRoute, redirect as routerRedirect } from '@tanstack/react-router'
import { z } from 'zod'
import { SelectTenantPage } from '@/features/auth/components/SelectTenantPage'
import { safeRedirect } from '@/features/auth/lib/redirect'
import { getAccessToken, refreshAccessToken } from '@/shared/api/http'

export const Route = createFileRoute('/select-tenant')({
  validateSearch: z.object({ redirect: z.string().optional().catch(undefined) }),
  beforeLoad: async () => {
    if (getAccessToken()) return
    try {
      await refreshAccessToken()
    } catch {
      throw routerRedirect({ to: '/login' })
    }
  },
  component: SelectTenant,
})

function SelectTenant() {
  const navigate = Route.useNavigate()
  const { redirect } = Route.useSearch()
  return (
    <SelectTenantPage
      onSelected={() => void navigate({ href: safeRedirect(redirect), replace: true })}
    />
  )
}
