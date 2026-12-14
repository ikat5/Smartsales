import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { NetworkPage } from '@/features/distribution/components/NetworkPage'

export const Route = createFileRoute('/_app/network')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'data.view'),
  component: NetworkPage,
})
