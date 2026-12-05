import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { PlansPage } from '@/features/plans/components/PlansPage'

export const Route = createFileRoute('/_app/plans/')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: PlansPage,
})
