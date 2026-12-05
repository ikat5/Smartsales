import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ForecastPage } from '@/features/forecast/components/ForecastPage'
import { forecastSearch } from '@/features/forecast/model'

export const Route = createFileRoute('/_app/forecast/')({
  validateSearch: forecastSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'forecast.view'),
  component: ForecastRoute,
})

function ForecastRoute() {
  const navigate = Route.useNavigate()
  const { q, category, confidence, product } = Route.useSearch()
  return (
    <ForecastPage
      search={{ q, category, confidence, product }}
      onSearch={(next) => void navigate({ search: next, replace: true })}
    />
  )
}
