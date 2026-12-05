import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/exports')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'export.create'),
  component: () => null,
})
