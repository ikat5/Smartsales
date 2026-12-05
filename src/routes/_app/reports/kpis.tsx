import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { KpisPage } from '@/features/reports/components/KpisPage'

export const Route = createFileRoute('/_app/reports/kpis')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: KpisPage,
})
