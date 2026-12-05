import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/entities/session/session'
import { SettingsLayout } from '@/features/settings/components/SettingsLayout'

export const Route = createFileRoute('/_app/settings')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'settings.manage'),
  component: SettingsLayout,
})
