import { createFileRoute } from '@tanstack/react-router'
import { UsersSection } from '@/features/settings/components/UsersSection'

export const Route = createFileRoute('/_app/settings/users')({ component: UsersSection })
