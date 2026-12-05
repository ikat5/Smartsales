import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/audit')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'audit.view'),
  component: () => null,
})
