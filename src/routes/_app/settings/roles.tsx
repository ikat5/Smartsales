import { createFileRoute } from '@tanstack/react-router'
import { RolesSection } from '@/features/settings/components/RolesSection'

export const Route = createFileRoute('/_app/settings/roles')({ component: RolesSection })
