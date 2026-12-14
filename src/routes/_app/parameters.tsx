import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { ParametersPage } from '@/features/distribution/components/ParametersPage'

export const Route = createFileRoute('/_app/parameters')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'data.view'),
  component: ParametersPage,
})
