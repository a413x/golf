/**
 * Скошенный поворот (`skew-corner`): мяч, катящийся вплотную к внешнему бортику, на диагонали
 * заворачивает в выходную дорожку. С отскоком обычного бортика (0,8) он отражался почти строго
 * вбок, ниже линии внутреннего бортика выходной дорожки, и отскакивал от внутреннего угла назад
 * (плейтест, городской уровень). Диагональ — поверхность `corner` с меньшим отскоком.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCourse } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

describe('скошенный поворот', () => {
  // Прямая вдоль +z, поворот налево (−x), прямая и лунка.
  const course = buildCourse(
    LevelSchema.parse({
      version: 1,
      id: 'corner',
      name: 'corner',
      par: 3,
      start: { cell: [0, 0] },
      elements: [],
      tiles: [
        { type: 'end', cell: [0, 0], rot: 180 },
        { type: 'straight', cell: [0, 1], rot: 0 },
        { type: 'straight', cell: [0, 2], rot: 0 },
        { type: 'skew-corner', cell: [0, 3], rot: 0 },
        { type: 'straight', cell: [-1, 3], rot: 90 },
        { type: 'straight', cell: [-2, 3], rot: 90 },
        { type: 'hole-square', cell: [-3, 3], rot: 270 },
      ],
    }),
    TILE_CATALOG,
    R,
  )

  it.each([0.34, 0.3, 0.2].flatMap((x) => [2, 3, 4, 6, 8, 12].map((v) => [x, v] as const)))(
    'мяч у внешнего бортика (x = %d) на %d м/с заворачивает, а не отскакивает от внутреннего угла',
    (x, speed) => {
      const tw = makeCourseWorld(course)
      tw.ball.setTranslation({ x, y: 0.113, z: 1 }, true)
      for (let i = 0; i < 3; i++) tw.step()
      tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
      tw.ball.setAngvel({ x: speed / R, y: 0, z: 0 }, true)
      for (let i = 0; i < 200; i++) {
        tw.step()
        const p = tw.ball.translation()
        const v = tw.ball.linvel()
        // У внутреннего угла (выход поворота) мяч не должен лететь обратно, к диагонали.
        const bounced = p.x > -0.6 && p.x < -0.2 && p.z < 3 && v.x > 0.3
        expect(bounced, `шаг ${i}: ${JSON.stringify(p)} ${JSON.stringify(v)}`).toBe(false)
      }
    },
  )
})
