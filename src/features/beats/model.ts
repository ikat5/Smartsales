import { z } from 'zod'

export const calendarSearch = z.object({
  territory: z.string().uuid().optional().catch(undefined),
})
export type CalendarSearch = z.infer<typeof calendarSearch>
