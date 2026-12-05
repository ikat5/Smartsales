import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { LoginPage } from '@/features/auth/components/LoginPage'
import { safeRedirect } from '@/features/auth/lib/redirect'

export const Route = createFileRoute('/login')({
  validateSearch: z.object({
    redirect: z.string().optional().catch(undefined),
    expired: z.boolean().optional().catch(undefined),
  }),
  component: Login,
})

function Login() {
  const navigate = Route.useNavigate()
  const { redirect, expired } = Route.useSearch()
  return (
    <LoginPage
      expired={expired ?? false}
      onSignedIn={(user) =>
        void (user
          ? navigate({ href: safeRedirect(redirect), replace: true })
          : navigate({ to: '/select-tenant', search: { redirect } }))
      }
    />
  )
}
