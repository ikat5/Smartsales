import { createFileRoute, Outlet, useParams } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { TargetsPage } from '@/features/targets/components/TargetsPage'
import { targetsSearch } from '@/features/targets/model'

export const Route = createFileRoute('/_app/targets')({
  validateSearch: targetsSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'target.view'),
  component: Targets,
})

function Targets() {
  const navigate = Route.useNavigate()
  const { targetId } = useParams({ strict: false })
  const { level, q, territory, salesman, confidence, flag, review, sort } = Route.useSearch()
  return (
    <TargetsPage
      search={{ level, q, territory, salesman, confidence, flag, review, sort }}
      onSearch={(next) => void navigate({ to: '/targets', search: next, replace: true })}
      onOpen={(id) =>
        void navigate({
          to: '/targets/$targetId',
          params: { targetId: id },
          search: (prev) => prev,
        })
      }
      openId={targetId}
    >
      <Outlet />
    </TargetsPage>
  )
}
