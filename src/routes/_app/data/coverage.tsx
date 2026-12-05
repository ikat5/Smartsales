import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { CoveragePage } from '@/features/intake/components/CoveragePage'

export const Route = createFileRoute('/_app/data/coverage')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'data.view'),
  component: CoveragePage,
})
