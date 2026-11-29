import { z } from 'zod'
import { CellSchema } from '../level-primitives'

/** Вода: прямоугольник клеток от from до to включительно (F-30). */
export const WaterSchema = z.object({
  kind: z.literal('water'),
  from: CellSchema,
  to: CellSchema,
})

export type Water = z.infer<typeof WaterSchema>
