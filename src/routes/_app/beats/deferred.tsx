import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { DeferredPage } from '@/features/beats/components/DeferredPage'
import { deferredSearch } from '@/features/beats/model'

export const Route = createFileRoute('/_app/beats/deferred')({
  validateSearch: deferredSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: Deferred,
})

function Deferred() {
  const navigate = Route.useNavigate()
  const { reason, salesman } = Route.useSearch()
  return (
    <DeferredPage
      search={{ reason, salesman }}
      onSearch={(next) => void navigate({ search: next, replace: true })}
    />
  )
}
