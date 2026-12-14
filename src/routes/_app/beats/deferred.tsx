import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { DeferredPage } from '@/features/beats/components/DeferredPage'

export const Route = createFileRoute('/_app/beats/deferred')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'territory.view'),
  component: DeferredPage,
})
