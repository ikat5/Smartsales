import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { UploadsPage } from '@/features/intake/components/UploadsPage'

export const Route = createFileRoute('/_app/data/uploads/')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'data.view'),
  component: UploadsPage,
})
