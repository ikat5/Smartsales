import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { CalendarPage } from '@/features/beats/components/CalendarPage'
import { calendarSearch } from '@/features/beats/model'

export const Route = createFileRoute('/_app/beats/calendar')({
  validateSearch: calendarSearch,
  beforeLoad: ({ context }) => requirePermission(context.user, 'territory.view'),
  component: Calendar,
})

function Calendar() {
  const navigate = Route.useNavigate()
  return (
    <CalendarPage
      search={Route.useSearch()}
      onSearch={(patch) =>
        void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
      }
    />
  )
}
