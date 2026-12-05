import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ReconciliationPage } from '@/features/targets/components/ReconciliationPage'
import { reconciliationSearch } from '@/features/targets/model'

export const Route = createFileRoute('/_app/targets_/reconciliation')({
  validateSearch: reconciliationSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: ReconciliationRoute,
})

function ReconciliationRoute() {
  const navigate = Route.useNavigate()
  const { infeasible } = Route.useSearch()
  return (
    <ReconciliationPage
      onlyInfeasible={infeasible ?? false}
      onOnlyInfeasible={(on) =>
        void navigate({
          search: (prev) => ({ ...prev, infeasible: on || undefined }),
          replace: true,
        })
      }
      onTerritory={(territory) => void navigate({ to: '/targets', search: { territory } })}
    />
  )
}
