import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { RoutePage } from '@/features/beats/components/RoutePage'

export const Route = createFileRoute('/_app/beats/$salesmanId/$date')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: BeatRoute,
})

function BeatRoute() {
  return <RoutePage {...Route.useParams()} />
}
