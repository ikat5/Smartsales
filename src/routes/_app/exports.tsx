import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { ExportsPage } from '@/features/exports/components/ExportsPage'

export const Route = createFileRoute('/_app/exports')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'export.create'),
  component: ExportsPage,
})
