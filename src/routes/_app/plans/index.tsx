import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { PlansPage } from '@/features/plans/components/PlansPage'

export const Route = createFileRoute('/_app/plans/')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: PlansPage,
})
