import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/data/manual-queue')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'data.view'),
  component: () => null,
})
