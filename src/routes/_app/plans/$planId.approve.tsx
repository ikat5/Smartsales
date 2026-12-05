import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/plans/$planId/approve')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: () => null,
})
