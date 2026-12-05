import { z } from 'zod'
import { Confidence } from '@/shared/api/generated/model'

export const forecastSearch = z.object({
  q: z.string().optional().catch(undefined),
  category: z.string().optional().catch(undefined),
  confidence: z.enum(Confidence).optional().catch(undefined),
  product: z.string().optional().catch(undefined),
})
export type ForecastSearch = z.infer<typeof forecastSearch>
