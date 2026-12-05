import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { ApprovePage } from '@/features/plans/components/ApprovePage'

export const Route = createFileRoute('/_app/plans/$planId/approve')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: ApproveRoute,
})

function ApproveRoute() {
  const { planId } = Route.useParams()
  return <ApprovePage key={planId} planId={planId} />
}
