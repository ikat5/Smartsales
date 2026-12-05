import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ScenariosPage } from '@/features/forecast/components/ScenariosPage'

export const Route = createFileRoute('/_app/forecast/scenarios')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'forecast.view'),
  component: ScenariosPage,
})
