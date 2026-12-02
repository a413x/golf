import { z } from 'zod'
import { CellSchema, LevelIndexSchema, RotationSchema } from '../level-primitives'

const Portal = z.object({ cell: CellSchema, level: LevelIndexSchema, rot: RotationSchema })

/** Телепорт: пара вход–выход, скорость сохраняется по модулю (F-33). */
export const TeleportSchema = z.object({
  kind: z.literal('teleport'),
  id: z.string().min(1),
  in: Portal,
  out: Portal,
})

export type Teleport = z.infer<typeof TeleportSchema>
