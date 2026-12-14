import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { ComparePage } from '@/features/plans/components/PlansPage'

export const Route = createFileRoute('/_app/plans/$planId/compare/$otherId')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: CompareRoute,
})

function CompareRoute() {
  const { planId, otherId } = Route.useParams()
  return <ComparePage planId={planId} otherId={otherId} />
}
