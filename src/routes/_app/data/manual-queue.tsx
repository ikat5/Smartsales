import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ManualQueuePage } from '@/features/intake/components/ManualQueuePage'
import { queueSearch } from '@/features/intake/model'

export const Route = createFileRoute('/_app/data/manual-queue')({
  validateSearch: queueSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'data.view'),
  component: ManualQueue,
})

function ManualQueue() {
  const navigate = Route.useNavigate()
  const { q, reason, district } = Route.useSearch()
  return (
    <ManualQueuePage
      search={{ q, reason, district }}
      onSearch={(next) => void navigate({ search: next, replace: true })}
    />
  )
}
