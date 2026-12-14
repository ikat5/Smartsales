import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { PlanPage } from '@/features/plans/components/PlanPage'

export const Route = createFileRoute('/_app/plans/$planId/approve')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: PlanRoute,
})

function PlanRoute() {
  const { planId } = Route.useParams()
  return <PlanPage key={planId} planId={planId} />
}
