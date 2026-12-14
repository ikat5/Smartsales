import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { DatasetsPage } from '@/features/distribution/components/DatasetsPage'

export const Route = createFileRoute('/_app/datasets')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'data.view'),
  component: DatasetsPage,
})
