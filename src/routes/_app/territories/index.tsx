import { createFileRoute } from '@tanstack/react-router'
import { useCallback } from 'react'
import { requirePermission } from '@/entities/session/session'
import { TerritoriesPage } from '@/features/territories/components/TerritoriesPage'
import { territoriesSearch, type TerritoriesSearch } from '@/features/territories/model'

export const Route = createFileRoute('/_app/territories/')({
  validateSearch: territoriesSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: Territories,
})

function Territories() {
  const navigate = Route.useNavigate()
  const onSearch = useCallback(
    (patch: Partial<TerritoriesSearch>) =>
      void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true }),
    [navigate],
  )
  return <TerritoriesPage search={Route.useSearch()} onSearch={onSearch} />
}
