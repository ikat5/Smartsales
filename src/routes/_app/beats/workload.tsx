import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { WorkloadPage } from '@/features/beats/components/WorkloadPage'

export const Route = createFileRoute('/_app/beats/workload')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'territory.view'),
  component: WorkloadPage,
})
