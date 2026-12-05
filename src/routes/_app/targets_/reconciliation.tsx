import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/targets_/reconciliation')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: () => null,
})
