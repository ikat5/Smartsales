import { createFileRoute } from '@tanstack/react-router'
import { TodayPage } from '@/features/beats/components/TodayPage'

export const Route = createFileRoute('/_app/me/today')({ component: TodayPage })
