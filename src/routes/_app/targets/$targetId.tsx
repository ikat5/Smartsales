import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_app/targets/$targetId')({
  component: () => null,
})
