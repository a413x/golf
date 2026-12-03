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
        // Первый проход: мяч ушёл в выходную дорожку — дальше он может вернуться от её конца.
        if (p.x < -0.8) break
        // У внутреннего угла (выход поворота) мяч не должен лететь обратно, к диагонали.
        const bounced = p.x > -0.6 && p.x < -0.2 && p.z < 3 && v.x > 0.3
        expect(bounced, `шаг ${i}: ${JSON.stringify(p)} ${JSON.stringify(v)}`).toBe(false)
      }
    },
  )

  // Встречное направление — из выходной дорожки вдоль её бортиков, в том числе вдоль внутреннего,
  // мимо столбика во внутреннем углу (его угол торчал в дорожку, мяч отлетал назад).
  it.each([0.34, 0.2, -0.2, -0.34].flatMap((z) => [2, 4, 8, 12].map((v) => [z, v] as const)))(
    'мяч из выходной дорожки (z = %d) на %d м/с не отлетает назад',
    (dz, speed) => {
      const tw = makeCourseWorld(course)
      tw.ball.setTranslation({ x: -1.6, y: 0.113, z: 3 + dz }, true)
      for (let i = 0; i < 3; i++) tw.step()
      tw.ball.setLinvel({ x: speed, y: 0, z: 0 }, true)
      tw.ball.setAngvel({ x: 0, y: 0, z: -speed / R }, true)
      let entered = false
      for (let i = 0; i < 120; i++) {
        tw.step()
        const p = tw.ball.translation()
        const v = tw.ball.linvel()
        // Первый проход через клетку поворота — не назад, в дорожку, из которой мяч приехал (−x).
        const inCorner = Math.abs(p.x) < 0.6 && Math.abs(p.z - 3) < 0.6
        if (inCorner) entered = true
        else if (entered) break
        // Обратно в дорожку, откуда приехал, — по −x в верхней половине клетки (у её выхода −x);
        // в нижней половине мяч уже выезжает в дорожку −z, и движение вбок там — обычный отскок.
        if (inCorner && p.z > 2.9) expect(v.x, `шаг ${i}: ${JSON.stringify(p)}`).toBeGreaterThan(-1)
      }
    },
  )

  // Стык с прямой: мяч, съезжающий вдоль диагонали к прямой, выезжает на неё вдоль её бортика.
  // Был карман между прямоугольным боксом диагонали и торцом бортика прямой — мяч бился в торец.
  it.each([2, 4, 8, 12].flatMap((v) => [0.01, 0.04].map((gap) => [v, gap] as const)))(
    'мяч вдоль диагонали на %d м/с (зазор %d м) выезжает на прямую, а не отскакивает от стыка',
    (speed, gap) => {
      const tw = makeCourseWorld(course)
      // Центр мяча на gap от лицевой стороны диагонали (x + z ≈ −0,038), посередине клетки.
      const d = -0.038 - (R + gap) * Math.SQRT2
      tw.ball.setTranslation({ x: 0.15, y: 0.113, z: 3 + d - 0.15 }, true)
      for (let i = 0; i < 3; i++) tw.step()
      tw.ball.setLinvel({ x: -speed / Math.SQRT2, y: 0, z: speed / Math.SQRT2 }, true)
      for (let i = 0; i < 90; i++) {
        tw.step()
        const p = tw.ball.translation()
        const v = tw.ball.linvel()
        // У стыка (край клетки −x) мяч не летит обратно, к диагонали.
        if (p.x < -0.3 && p.x > -0.8 && p.z > 3)
          expect(v.x, `шаг ${i}: ${JSON.stringify(p)} ${JSON.stringify(v)}`).toBeLessThan(0.3)
        if (p.x < -0.8) break
      }
    },
  )
})
