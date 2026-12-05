import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/targets')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: () => null,
})
