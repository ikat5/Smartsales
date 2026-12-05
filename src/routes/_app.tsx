import { createFileRoute, redirect, retainSearchParams } from '@tanstack/react-router'
import { AppShell } from '@/app/shell/AppShell'
import { selectionSearch } from '@/entities/plan/selection'
import { ensureConfig, ensureSession } from '@/entities/session/session'
import { ApiError } from '@/shared/api/http'

export const Route = createFileRoute('/_app')({
  validateSearch: selectionSearch,
  search: { middlewares: [retainSearchParams(['plan', 'month'])] },
  beforeLoad: async ({ context, location }) => {
    try {
      const user = await ensureSession(context.queryClient)
      await ensureConfig(context.queryClient)
      return { user }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        throw redirect({ to: '/login', search: { redirect: location.href } })
      }
      throw error
    }
  },
  component: AppShell,
})
