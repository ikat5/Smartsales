import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { TrucksPage } from '@/features/distribution/components/TrucksPage'

export const Route = createFileRoute('/_app/trucks')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'data.view'),
  component: TrucksPage,
})
