import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/territories/$territoryId')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: () => null,
})
