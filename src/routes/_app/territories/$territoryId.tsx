import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { TerritoryPage } from '@/features/territories/components/TerritoryPage'
import { territoryShopsSearch } from '@/features/territories/model'

export const Route = createFileRoute('/_app/territories/$territoryId')({
  validateSearch: territoryShopsSearch,
  beforeLoad: ({ context, params }) =>
    requirePermission(context.user, 'territory.view', { territoryId: params.territoryId }),
  component: TerritoryRoute,
})

function TerritoryRoute() {
  const { territoryId } = Route.useParams()
  const { q, importance, location } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <TerritoryPage
      territoryId={territoryId}
      search={{ q, importance, location }}
      onSearch={(next) => void navigate({ search: next, replace: true })}
    />
  )
}
