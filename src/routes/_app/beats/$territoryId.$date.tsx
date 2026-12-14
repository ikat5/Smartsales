import { createFileRoute } from '@tanstack/react-router'
import { requireOffice } from '@/entities/session/session'
import { DayPage } from '@/features/beats/components/DayPage'

export const Route = createFileRoute('/_app/beats/$territoryId/$date')({
  beforeLoad: ({ context }) => requireOffice(context.user, 'territory.view'),
  component: Day,
})

function Day() {
  const { territoryId, date } = Route.useParams()
  return <DayPage territoryId={territoryId} date={date} />
}
