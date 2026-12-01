/**
 * КОНТРАКТ. Меняется только отдельным коммитом в main.
 * Формат уровня: docs/architecture.md §7. Схема каждого элемента — свой модуль в core/elements/;
 * новый элемент добавляется одной строкой в ElementSchema.
 */
import { z } from 'zod'
import { BoosterSchema } from './elements/booster'
import { ObstacleSchema } from './elements/obstacle'
import { TeleportSchema } from './elements/teleport'
import { WaterSchema } from './elements/water'
import { CellSchema, RotationSchema } from './level-primitives'

export const ElementSchema = z.discriminatedUnion('kind', [
  WaterSchema,
  ObstacleSchema,
  BoosterSchema,
  TeleportSchema,
])

export const TileSchema = z.object({
  /** Ключ в каталоге тайлов (scene/tiles/catalog.ts). */
  type: z.string().min(1),
  cell: CellSchema,
  rot: RotationSchema.default(0),
})

export const LevelSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(/^[a-z0-9-]+$/, 'id: только строчные латинские буквы, цифры и дефис'),
  name: z.string().min(1),
  par: z.number().int().positive(),
  /** Лимит ударов (F-22). Если не задан, используется значение по умолчанию из правил. */
  strokeLimit: z.number().int().positive().optional(),
  start: z.object({ cell: CellSchema, height: z.number().default(0) }),
  tiles: z.array(TileSchema).min(1),
  elements: z.array(ElementSchema).default([]),
  camera: z.object({ yaw: z.number(), distance: z.number().positive() }).optional(),
})

export type Tile = z.infer<typeof TileSchema>
export type LevelElement = z.infer<typeof ElementSchema>
export type Level = z.infer<typeof LevelSchema>

/**
 * Набор лунок («уровень» в интерфейсе, «Уровень 1», «Уровень 2»…): файл `levels/<NN-папка>/course.json`. Лунки набора —
 * JSON-файлы в той же папке, порядок файлов = порядок лунок; порядок папок = порядок наборов.
 * id лунок уникальны во всей игре: по ним хранятся рекорды.
 */
export const LevelSetSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(/^[a-z0-9-]+$/, 'id: только строчные латинские буквы, цифры и дефис'),
  /**
   * id лунки набора для превью в меню выбора уровня (снимок `public/previews/<id набора>.webp`
   * делает `npm run previews`). По умолчанию — последняя лунка набора.
   */
  preview: z.string().optional(),
  /**
   * Оформление уровня: `park` — трава и долина (по умолчанию), `city` — серые дорожки,
   * жёлто-серые объекты, город вокруг трассы; `egypt` — песчаник, пустыня и пирамиды.
   */
  theme: z.enum(['park', 'city', 'egypt']).default('park'),
})

export type LevelTheme = z.infer<typeof LevelSetSchema>['theme']

export type LevelSetMeta = z.infer<typeof LevelSetSchema>
