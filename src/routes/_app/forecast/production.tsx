import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ProductionPage } from '@/features/production/components/ProductionPage'
import { productionSearch } from '@/features/production/model'

export const Route = createFileRoute('/_app/forecast/production')({
  validateSearch: productionSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'forecast.view'),
  component: ProductionRoute,
})

function ProductionRoute() {
  const navigate = Route.useNavigate()
  const { scenario, q, category, short } = Route.useSearch()
  return (
    <ProductionPage
      search={{ scenario, q, category, short }}
      onSearch={(next) => void navigate({ search: next, replace: true })}
    />
  )
}
