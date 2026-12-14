import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { getListPlansQueryOptions } from '@/shared/api/generated/backend/endpoints/plans/plans'
import { tq } from '@/shared/api/query'
import type { PlanStatus } from '@/shared/api/generated/model'
import { StatusPill, type Tone } from '@/shared/components/StatusPill'

// shortcut: first 100 versions only (the backend page limit); add paging when a tenant has more.
export const usePlans = () =>
  useQuery({
    ...tq(getListPlansQueryOptions({ pageSize: 100 })),
    select: (page) => page.items,
  })

export const PLAN_TONE: Record<string, Tone> = {
  draft: 'neutral',
  pending_approval: 'warning',
  approved: 'info',
  published: 'success',
  superseded: 'neutral',
}

export function PlanStatusPill({ status }: { status: string }) {
  const { t } = useTranslation()
  return <StatusPill tone={PLAN_TONE[status]}>{t(`planStatus.${status as PlanStatus}`)}</StatusPill>
}
