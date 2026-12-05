import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { VersionDiff } from '@/features/plans/components/VersionDiff'
import { compareSearch } from '@/features/plans/model'

export const Route = createFileRoute('/_app/plans/$planId/compare/$otherId')({
  validateSearch: compareSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: CompareRoute,
})

function CompareRoute() {
  const navigate = Route.useNavigate()
  const { planId, otherId } = Route.useParams()
  const { kind = 'territory' } = Route.useSearch()
  return (
    <VersionDiff
      baseId={planId}
      otherId={otherId}
      kind={kind}
      onVersions={(base, other) =>
        void navigate({ params: { planId: base, otherId: other }, search: (s) => s, replace: true })
      }
      onKind={(next) => void navigate({ search: (s) => ({ ...s, kind: next }), replace: true })}
    />
  )
}
