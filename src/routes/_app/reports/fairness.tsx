import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { FairnessPage } from '@/features/reports/components/FairnessPage'

export const Route = createFileRoute('/_app/reports/fairness')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'target.view'),
  component: FairnessPage,
})
