import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/beats/$salesmanId/$date')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: () => null,
})
