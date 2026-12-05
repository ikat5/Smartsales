import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { AuditPage } from '@/features/audit/components/AuditPage'
import { auditSearch } from '@/features/audit/model'

export const Route = createFileRoute('/_app/audit')({
  validateSearch: auditSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'audit.view'),
  component: AuditRoute,
})

function AuditRoute() {
  const navigate = Route.useNavigate()
  const { action, type, entity, actor, from, to, page } = Route.useSearch()
  return (
    <AuditPage
      search={{ action, type, entity, actor, from, to, page }}
      onSearch={(next) => void navigate({ search: next, replace: true })}
    />
  )
}
