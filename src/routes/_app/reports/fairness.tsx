import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { FairnessPage } from '@/features/reports/components/FairnessPage'
import { fairnessSearch } from '@/features/reports/model'

export const Route = createFileRoute('/_app/reports/fairness')({
  validateSearch: fairnessSearch,
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: FairnessRoute,
})

function FairnessRoute() {
  const navigate = Route.useNavigate()
  const { by = 'district' } = Route.useSearch()
  return (
    <FairnessPage
      by={by}
      onBy={(next) => void navigate({ search: (s) => ({ ...s, by: next }), replace: true })}
    />
  )
}
