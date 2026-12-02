import { z } from 'zod'
import { CellSchema, LevelIndexSchema, RotationSchema, Vec3Schema } from '../level-primitives'

/** Фаза в долях периода, 0..1. Период в секундах времени уровня (шаги физики, F-34). */
const timing = {
  period: z.number().positive(),
  phase: z.number().min(0).max(1).default(0),
}

export const MotionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rotate'), axis: z.enum(['x', 'y', 'z']), ...timing }),
  z.object({
    type: z.literal('pingpong'),
    /** Смещение крайнего положения от исходного, в клетках. */
    offset: Vec3Schema,
    easing: z.enum(['linear', 'sine']).default('sine'),
    ...timing,
  }),
])

/** Движущееся препятствие (F-31). */
export const ObstacleSchema = z.object({
  kind: z.literal('obstacle'),
  model: z.string().min(1),
  cell: CellSchema,
  level: LevelIndexSchema,
  rot: RotationSchema.default(0),
  motion: MotionSchema,
})

export type Motion = z.infer<typeof MotionSchema>
export type Obstacle = z.infer<typeof ObstacleSchema>
