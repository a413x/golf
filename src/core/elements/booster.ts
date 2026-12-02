import { z } from 'zod'
import { CellSchema, LevelIndexSchema, RotationSchema } from '../level-primitives'

/** Бустер: доводит скорость мяча вдоль dir до targetSpeed (F-32). */
export const BoosterSchema = z.object({
  kind: z.literal('booster'),
  cell: CellSchema,
  level: LevelIndexSchema,
  dir: RotationSchema,
  targetSpeed: z.number().positive(),
})

export type Booster = z.infer<typeof BoosterSchema>
