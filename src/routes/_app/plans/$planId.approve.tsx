import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ApprovePage } from '@/features/plans/components/ApprovePage'

export const Route = createFileRoute('/_app/plans/$planId/approve')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: ApproveRoute,
})

function ApproveRoute() {
  const { planId } = Route.useParams()
  return <ApprovePage key={planId} planId={planId} />
}
