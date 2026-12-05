import { createFileRoute, redirect } from '@tanstack/react-router'
import { DashboardPage } from '@/features/dashboard/components/DashboardPage'
import { can, isSalesmanOnly } from '@/shared/lib/rbac'

export const Route = createFileRoute('/_app/')({
  beforeLoad: ({ context }) => {
    // Everyone signs in at "/", so roles without an overview continue to their own first page.
    if (isSalesmanOnly(context.user)) throw redirect({ to: '/me/today', replace: true })
    if (!can(context.user, 'target.view')) throw redirect({ to: '/data/uploads', replace: true })
  },
  component: DashboardPage,
})
