import { createFileRoute } from '@tanstack/react-router'
import { TargetDrawer } from '@/features/targets/components/TargetDrawer'

export const Route = createFileRoute('/_app/targets/$targetId')({ component: TargetRoute })

function TargetRoute() {
  const navigate = Route.useNavigate()
  const { targetId } = Route.useParams()
  return (
    <TargetDrawer
      key={targetId}
      targetId={targetId}
      onClose={() => void navigate({ to: '/targets', search: (prev) => prev })}
    />
  )
}
