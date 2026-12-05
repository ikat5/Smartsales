import {
  getGetMeMockHandler,
  getGetMyTodayMockHandler,
  getUpdateMeMockHandler,
} from '@/shared/api/generated/endpoints/me/me.msw'
import { getGetConfigMockHandler } from '@/shared/api/generated/endpoints/config/config.msw'
import type { TodayView } from '@/shared/api/generated/model'
import { businessDate, isDayOff } from '../fixtures/calendar'
import { DATASETS } from '../fixtures/datasets'
import { PLAN_ID, shopTargetRow, sumsByTerritory } from '../fixtures/targets'
import { SALESMAN_OF_USER, users } from '../fixtures/users'
import { getBeat, shopIndex, world } from '../fixtures/world'
import { forbidden, guard } from '../lib/respond'
import { monthPeriod } from '@/shared/lib/dates'

export const meHandlers = [
  getGetMeMockHandler(guard(null, (_, user) => user)),
  getUpdateMeMockHandler(
    guard(null, async ({ request }, user) => {
      const change = await request.json()
      const stored = users.find((u) => u.id === user.id)
      if (stored) Object.assign(stored, change)
      return { ...user, ...change }
    }),
  ),
  getGetMyTodayMockHandler(
    guard(null, (_, user): TodayView => {
      const w = world()
      const salesman = w.salesmen.find((s) => s.id === SALESMAN_OF_USER[user.id])
      if (!salesman) throw forbidden()
      const date = businessDate()
      const month = date.slice(0, 7)
      const sums = sumsByTerritory(month).get(salesman.territoryIds[0] ?? '')
      const source = { kind: 'erp', ref: 'ERP' } as const
      const base: TodayView = {
        date,
        salesman: { ...salesman, name: user.name },
        shops: [],
        targets: [],
      }
      if (sums) {
        base.monthTarget = {
          value: sums.final,
          unit: 'units',
          type: 'approved_target',
          period: monthPeriod(month),
          source: { kind: 'manual', ref: 'Plan v12' },
        }
        base.monthActual = {
          value: Math.round(sums.actual * 0.17),
          unit: 'units',
          type: 'actual_sales',
          period: { start: `${month}-01`, end: date, grain: 'day' },
          source,
        }
      }
      if (isDayOff(date)) return base
      const beat = getBeat(salesman, date)
      return {
        ...base,
        beat,
        shops: beat.visits.flatMap((v) => w.shopById.get(v.shopId) ?? []),
        targets: beat.visits.map((v) => ({
          shopId: v.shopId,
          target: shopTargetRow(shopIndex(v.shopId), month).target.final,
        })),
      }
    }),
  ),
]

export const configHandlers = [
  getGetConfigMockHandler(
    guard(null, () => ({
      businessDate: businessDate(),
      currentPlanVersionId: PLAN_ID,
      maxUploadBytes: 100 * 1024 * 1024,
      maxUploadRows: 1_000_000,
      datasets: DATASETS,
    })),
  ),
]
