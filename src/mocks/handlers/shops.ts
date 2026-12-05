import { latLngToCell } from 'h3-js'
import {
  getAddToManualQueueMockHandler,
  getGetCoverageMockHandler,
  getListManualQueueMockHandler,
} from '@/shared/api/generated/endpoints/coverage/coverage.msw'
import {
  getGetShopMockHandler,
  getListShopHexesMockHandler,
  getListShopsMockHandler,
  getReassignShopsMockHandler,
  getSelectShopsInPolygonMockHandler,
  getSetShopLocationMockHandler,
} from '@/shared/api/generated/endpoints/shops/shops.msw'
import type { CoverageRow, ManualQueueItem, Shop, User } from '@/shared/api/generated/model'
import { businessDate } from '../fixtures/calendar'
import { audit, db, nowIso } from '../fixtures/db'
import { bumpTargets } from '../fixtures/targets'
import { forgetRoutes, world } from '../fixtures/world'
import { bboxOf, convexHull, inRing, type Point } from '../lib/geo'
import {
  bumpEtag,
  forbidden,
  guard,
  inScope,
  notFound,
  paginate,
  queryOf,
  withEtag,
} from '../lib/respond'
import { clearTileIndexes } from './tiles'

const matches = (shop: Shop, q: URLSearchParams) => {
  const text = q.get('q')?.trim().toLowerCase()
  return (
    (['territoryId', 'type', 'status', 'importance', 'locationStatus'] as const).every(
      (k) => !q.get(k) || shop[k] === q.get(k),
    ) &&
    (!text ||
      shop.name.toLowerCase().includes(text) ||
      shop.nameBn?.includes(text) ||
      shop.code.toLowerCase().includes(text))
  )
}

const visible = (user: User) => world().shops.filter((s) => inScope(user, s.territoryId))

const find = (id: string, user: User): Shop => {
  const shop = world().shopById.get(id)
  if (!shop) throw notFound('Shop')
  if (!inScope(user, shop.territoryId)) throw forbidden()
  return shop
}

let baseQueue: ManualQueueItem[] | undefined
function manualQueue(): ManualQueueItem[] {
  baseQueue ??= world()
    .shops.flatMap((shop, i): ManualQueueItem[] => {
      if (i % 4 !== 0 || shop.status === 'closed') return []
      const reason =
        shop.locationStatus === 'missing'
          ? 'missing_location'
          : shop.locationStatus === 'suspect'
            ? 'suspect_location'
            : shop.status === 'unverified'
              ? 'unverified_shop'
              : null
      return reason ? [{ shop, reason, addedAt: '2026-12-05T02:30:00+06:00' }] : []
    })
    .sort((a, b) => a.shop.importance.localeCompare(b.shop.importance))
  return [...db.manualQueue, ...baseQueue]
}

export function removeFromQueue(shopId: string) {
  const keep = (i: ManualQueueItem) => i.shop.id !== shopId
  db.manualQueue = db.manualQueue.filter(keep)
  baseQueue = baseQueue?.filter(keep)
}

export const coverageHandlers = [
  getGetCoverageMockHandler(
    guard('data.view', () => {
      const w = world()
      const group = (keyOf: (s: Shop) => string) => {
        const rows = new Map<string, CoverageRow>()
        w.shops.forEach((s, i) => {
          const key = keyOf(s)
          const row = rows.get(key) ?? { key, total: 0, ok: 0, missing: 0, suspect: 0 }
          row.total += w.weight(i)
          row[s.locationStatus] += w.weight(i)
          rows.set(key, row)
        })
        return [...rows.values()].sort((a, b) => b.missing / b.total - a.missing / a.total)
      }
      const all = group(() => 'all')[0] ?? { key: 'all', total: 0, ok: 0, missing: 0, suspect: 0 }
      return {
        total: all.total,
        ok: all.ok,
        missing: all.missing,
        suspect: all.suspect,
        asOf: businessDate(),
        byDistrict: group((s) => s.district),
        byType: group((s) => s.type),
      }
    }),
  ),
  getListManualQueueMockHandler(
    guard('data.view', ({ request }) => {
      const q = queryOf(request)
      const text = q.get('q')?.toLowerCase()
      return paginate(
        request,
        manualQueue().filter(
          (i) =>
            (!q.get('reason') || i.reason === q.get('reason')) &&
            (!q.get('district') || i.shop.district === q.get('district')) &&
            (!text ||
              i.shop.name.toLowerCase().includes(text) ||
              i.shop.nameBn?.includes(text) ||
              i.shop.code.toLowerCase().includes(text)),
        ),
      )
    }),
  ),
  getAddToManualQueueMockHandler(
    guard('territory.edit', async ({ request }, user) => {
      const { shopIds, reason } = await request.json()
      const queued = new Set(manualQueue().map((i) => i.shop.id))
      const fresh = shopIds.filter((id) => !queued.has(id))
      db.manualQueue.unshift(
        ...fresh.map((id) => ({
          shop: find(id, user),
          reason: 'manager_request' as const,
          note: reason,
          addedAt: nowIso(),
        })),
      )
      audit(user, 'manual_queue.add', 'shops', `${fresh.length}`, { reason })
      return { changed: fresh.length, skipped: shopIds.length - fresh.length }
    }),
  ),
]

const SELECT_LIMIT = 2000

export const shopHandlers = [
  getListShopsMockHandler(
    guard('data.view', ({ request }, user) =>
      paginate(
        request,
        visible(user).filter((s) => matches(s, queryOf(request))),
      ),
    ),
  ),
  getListShopHexesMockHandler(
    guard('territory.view', ({ request }, user) => {
      const q = queryOf(request)
      const resolution = Number(q.get('resolution') ?? 5)
      const counts = new Map<string, number>()
      const w = world()
      w.shops.forEach((s, i) => {
        if (!s.location || !inScope(user, s.territoryId) || !matches(s, q)) return
        const cell = latLngToCell(s.location.lat, s.location.lng, resolution)
        counts.set(cell, (counts.get(cell) ?? 0) + w.weight(i))
      })
      return [...counts].map(([h3, count]) => ({ h3, count }))
    }),
  ),
  getSelectShopsInPolygonMockHandler(
    guard('territory.view', async ({ request }, user) => {
      const body = await request.json()
      const ring = body.polygon as Point[]
      const hits = visible(user).filter(
        (s) =>
          s.location &&
          (!body.territoryId || s.territoryId === body.territoryId) &&
          (!body.type || s.type === body.type) &&
          (!body.status || s.status === body.status) &&
          inRing([s.location.lng, s.location.lat], ring),
      )
      return {
        total: hits.length,
        shops: hits.slice(0, SELECT_LIMIT),
        truncated: hits.length > SELECT_LIMIT,
      }
    }),
  ),
  getReassignShopsMockHandler(
    guard('territory.edit', async ({ request }, user) => {
      const { shopIds, territoryId, reason } = await request.json()
      const w = world()
      const to = w.territories.find((t) => t.id === territoryId)
      if (!to) throw notFound('Territory')
      const locked = new Set(w.territories.filter((t) => t.locked).map((t) => t.id))
      let changed = 0
      for (const id of shopIds) {
        const shop = find(id, user)
        if (
          locked.has(shop.territoryId ?? '') ||
          locked.has(territoryId) ||
          shop.territoryId === territoryId
        )
          continue
        const from = w.shopsByTerritory.get(shop.territoryId ?? '')
        from?.splice(from.indexOf(shop), 1)
        w.shopsByTerritory.get(territoryId)?.push(shop)
        shop.territoryId = territoryId
        changed++
      }
      for (const t of w.territories) {
        const own = w.shopsByTerritory.get(t.id) ?? []
        if (own.length === t.shopCount) continue
        t.shopCount = own.length
        const hull = convexHull(
          own.flatMap((s): Point[] => (s.location ? [[s.location.lng, s.location.lat]] : [])),
        )
        w.hulls.set(t.id, hull)
        t.bbox = bboxOf(hull)
      }
      forgetRoutes()
      clearTileIndexes()
      bumpTargets()
      audit(user, 'shops.reassign', 'territory', territoryId, { reason, after: { shops: changed } })
      return { changed, skipped: shopIds.length - changed }
    }),
  ),
  getGetShopMockHandler(
    guard('territory.view', ({ params, request }, user) =>
      withEtag(new URL(request.url).pathname, find(params.id, user)),
    ),
  ),
  getSetShopLocationMockHandler(
    guard('territory.edit', async ({ params, request }, user) => {
      const body = await request.json()
      const shop = find(params.id, user)
      bumpEtag(new URL(request.url).pathname.replace(/\/location$/, ''), request)
      const before = shop.location
      shop.location = body.location
      shop.locationStatus = 'ok'
      removeFromQueue(shop.id)
      forgetRoutes()
      clearTileIndexes()
      audit(user, 'shop.set_location', 'shop', shop.id, {
        reason: body.reason,
        before,
        after: body.location,
      })
      return shop
    }),
  ),
]
