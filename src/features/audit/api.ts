import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getListAuditQueryOptions } from '@/shared/api/generated/backend/endpoints/platform/platform'
import type { AuditEntry } from '@/shared/api/generated/backend/model'
import type { AuditLogEntry, Role } from '@/shared/api/generated/model'
import { tq } from '@/shared/api/query'
import type { AuditSearch } from './model'

export const AUDIT_PAGE_SIZE = 50

/** The timeline was drawn for the older entry shape; the backend names the actor but gives no id. */
export const toEntry = (e: AuditEntry): AuditLogEntry => ({
  id: String(e.id),
  at: e.at,
  actor: { id: e.actorName, name: e.actorName, role: e.actorRole as Role },
  action: e.action,
  entity: { type: e.entityType, id: e.entityId },
  reason: e.reason ?? undefined,
  before: e.before ?? undefined,
  after: e.after ?? undefined,
})

export const useAuditLog = (s: AuditSearch) =>
  useQuery({
    ...tq(
      getListAuditQueryOptions({
        entityType: s.type,
        entityId: s.entity,
        page: s.page ?? 1,
        pageSize: AUDIT_PAGE_SIZE,
      }),
    ),
    select: (page) => ({ ...page, items: page.items.map(toEntry) }),
    placeholderData: keepPreviousData,
  })
