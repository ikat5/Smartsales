import { z } from 'zod'
import { Role, type Constraints, type Holiday } from '@/shared/api/generated/model'
import { parseWholeNumber } from '@/shared/lib/format'

export const SECTIONS = [
  'users',
  'roles',
  'territories',
  'products',
  'constraints',
  'holidays',
] as const

export type Range = readonly [min: number, max: number]

export const PACK_SIZE: Range = [1, 10_000]
export const LEAD_TIME: Range = [0, 365]

export function wholeNumberIn(text: string, [min, max]: Range): number | null {
  const value = parseWholeNumber(text)
  return value !== null && value >= min && value <= max ? value : null
}

/** The same limits as the API contract, so a wrong value is caught before it is sent. */
export const CONSTRAINT_FIELDS: Record<
  'day' | 'visit' | 'target',
  readonly (readonly [keyof Constraints, Range])[]
> = {
  day: [
    ['shiftMinutes', [60, 720]],
    ['maxVisitsPerDay', [1, 100]],
  ],
  visit: [
    ['visitMinutesA', [1, 120]],
    ['visitMinutesB', [1, 120]],
    ['visitMinutesC', [1, 120]],
  ],
  target: [
    ['maxTargetChangePct', [0, 200]],
    ['minSimilarShops', [1, 100]],
  ],
}

export const userForm = z
  .object({
    name: z.string().trim().min(1, 'nameError'),
    email: z.email('emailError'),
    roles: z.array(z.enum(Role)).min(1, 'rolesError'),
    all: z.boolean(),
    territories: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: 'custom', path: ['territories'], message })
    if (!v.all && v.territories.length === 0) issue('scopeError')
    // The role exists to limit what is seen, so it may not be combined with everything.
    else if (v.all && v.roles.length > 0 && v.roles.every((r) => r === 'salesman'))
      issue('salesmanScope')
  })
export type UserForm = z.infer<typeof userForm>

export function holidayErrors(h: Omit<Holiday, 'id'>) {
  return {
    name: !h.name.trim() || !h.nameBn.trim(),
    dates: !h.start || !h.end || h.end < h.start,
  }
}
