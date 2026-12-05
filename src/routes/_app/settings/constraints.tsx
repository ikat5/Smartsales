import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/settings/constraints')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'settings.manage'),
  component: () => null,
})
