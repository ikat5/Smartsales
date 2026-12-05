import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/settings/holidays')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'settings.manage'),
  component: () => null,
})
