import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requirePermission } from '@/entities/session/session'
import { TerritoriesPage } from '@/features/territories/components/TerritoriesPage'

export const Route = createFileRoute('/_app/territories/')({
  validateSearch: z.object({
    district: z.string().optional().catch(undefined),
    territory: z.string().optional().catch(undefined),
  }),
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: TerritoriesRoute,
})

function TerritoriesRoute() {
  const navigate = Route.useNavigate()
  const { district, territory } = Route.useSearch()
  return (
    <TerritoriesPage
      district={district}
      selected={territory}
      onDistrict={(next) => void navigate({ search: { district: next }, replace: true })}
      onSelect={(id) => void navigate({ search: (s) => ({ ...s, territory: id }), replace: true })}
    />
  )
}
