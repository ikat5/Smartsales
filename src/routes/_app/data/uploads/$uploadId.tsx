import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { UploadDetailPage } from '@/features/intake/components/UploadDetailPage'

export const Route = createFileRoute('/_app/data/uploads/$uploadId')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'data.view'),
  component: UploadRoute,
})

function UploadRoute() {
  return <UploadDetailPage uploadId={Route.useParams().uploadId} />
}
