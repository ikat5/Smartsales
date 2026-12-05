import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/data/uploads/')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'data.view'),
  component: () => null,
})
