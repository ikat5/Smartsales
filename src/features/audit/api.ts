import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getListAuditEntriesQueryOptions } from '@/shared/api/generated/endpoints/audit/audit'
import { tq } from '@/shared/api/query'
import type { AuditSearch } from './model'

export const AUDIT_PAGE_SIZE = 50

export const useAuditLog = (s: AuditSearch) =>
  useQuery({
    ...tq(
      getListAuditEntriesQueryOptions({
        action: s.action,
        entityType: s.type,
        entityId: s.entity,
        actorId: s.actor,
        from: s.from,
        to: s.to,
        page: s.page ?? 1,
        pageSize: AUDIT_PAGE_SIZE,
      }),
    ),
    placeholderData: keepPreviousData,
  })
