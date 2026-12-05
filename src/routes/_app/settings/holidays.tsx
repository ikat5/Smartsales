import { createFileRoute } from '@tanstack/react-router'
import { HolidaysSection } from '@/features/settings/components/HolidaysSection'

export const Route = createFileRoute('/_app/settings/holidays')({ component: HolidaysSection })
