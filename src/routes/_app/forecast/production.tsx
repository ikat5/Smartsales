import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'

export const Route = createFileRoute('/_app/forecast/production')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'forecast.view'),
  component: () => null,
})
