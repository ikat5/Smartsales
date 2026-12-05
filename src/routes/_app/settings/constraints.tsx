import { createFileRoute } from '@tanstack/react-router'
import { ConstraintsSection } from '@/features/settings/components/ConstraintsSection'

export const Route = createFileRoute('/_app/settings/constraints')({
  component: ConstraintsSection,
})
