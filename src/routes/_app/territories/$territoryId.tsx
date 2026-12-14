import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requirePermission } from '@/entities/session/session'
import { TerritoryPage } from '@/features/territories/components/TerritoryPage'

export const Route = createFileRoute('/_app/territories/$territoryId')({
  validateSearch: z.object({ q: z.string().optional().catch(undefined) }),
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: TerritoryRoute,
})

function TerritoryRoute() {
  const navigate = Route.useNavigate()
  const { territoryId } = Route.useParams()
  const { q } = Route.useSearch()
  return (
    <TerritoryPage
      key={territoryId}
      territoryId={territoryId}
      q={q}
      onQ={(next) => void navigate({ search: (s) => ({ ...s, q: next }), replace: true })}
    />
  )
}
