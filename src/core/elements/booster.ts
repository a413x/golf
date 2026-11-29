import { z } from 'zod'
import { CellSchema, RotationSchema } from '../level-primitives'

/** Бустер: доводит скорость мяча вдоль dir до targetSpeed (F-32). */
export const BoosterSchema = z.object({
  kind: z.literal('booster'),
  cell: CellSchema,
  dir: RotationSchema,
  targetSpeed: z.number().positive(),
})

export type Booster = z.infer<typeof BoosterSchema>
