import { createFileRoute } from '@tanstack/react-router'
import { TerritoriesSection } from '@/features/settings/components/TerritoriesSection'

export const Route = createFileRoute('/_app/settings/territories')({
  component: SettingsTerritories,
})

function SettingsTerritories() {
  const navigate = Route.useNavigate()
  return (
    <TerritoriesSection
      onOpen={(territoryId) =>
        void navigate({ to: '/territories/$territoryId', params: { territoryId } })
      }
    />
  )
}
