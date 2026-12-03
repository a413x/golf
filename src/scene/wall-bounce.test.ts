/**
 * Отскок от прямого бортика на большой скорости. Плейтест: мяч «прилипал» к бортику вместо отскока,
 * дёргался и отлетал в странную сторону. Причины были в обходах CCD (scene/ball-ccd.ts): запасной
 * режим (мягкая CCD вместо жёсткой) включался и на ровном полу — без жёсткой CCD Rapier почти
 * не применяет упругость бортика; подъём мяча на пол искал «пол» среди всех коллайдеров и при
 * центре мяча чуть в бортике подкидывал мяч на весь радиус (5 см). Подброс здесь не проверяется:
 * удар почти в лоб на 25 м/с подкидывает мяч на столько же и без обходов (решатель Rapier); подъём
 * на пол теперь ограничен 1,5 см в самом коде.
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

describe('отскок от прямого бортика', () => {
  // Длинная прямая: бортики x = ±0,4 (лицевая сторона), клетки по 1 м — стыки на z = k + 0,5.
  const tiles = [
    { type: 'end', cell: [0, 0], rot: 180 },
    ...Array.from({ length: 14 }, (_, i) => ({ type: 'straight', cell: [0, i + 1], rot: 0 })),
    { type: 'hole-square', cell: [0, 15], rot: 0 },
  ]
  const course = buildCourse(
    LevelSchema.parse({
      version: 1,
      id: 'wall',
      name: 'wall',
      par: 3,
      start: { cell: [0, 0] },
      elements: [],
      tiles,
    }),
    TILE_CATALOG,
    R,
  )

  // Старт подобран так, что часть ударов приходится на стык клеток.
  it.each(
    [10, 20, 30, 45, 60].flatMap((ang) =>
      [8, 12, 17, 25].flatMap((v) => [1.0, 1.2].map((z) => [ang, v, z] as const)),
    ),
  )('под %d° на %d м/с (старт z = %d): мяч отскакивает, а не прилипает', (ang, speed, z0) => {
    const tw = makeCourseWorld(course)
    tw.ball.setTranslation({ x: -0.2, y: 0.113, z: z0 }, true)
    for (let i = 0; i < 3; i++) tw.step()
    const a = (ang * Math.PI) / 180
    const vn = speed * Math.sin(a)
    const vt = speed * Math.cos(a)
    tw.ball.setLinvel({ x: vn, y: 0, z: vt }, true)
    tw.ball.setAngvel({ x: vt / R, y: 0, z: -vn / R }, true)
    for (let i = 0; i < 60; i++) {
      tw.step()
      const v = tw.ball.linvel()
      if (v.x < 0) {
        // Отскок в шаге удара: поперёк — с упругостью (не прилип), вдоль — в ту же сторону.
        expect(-v.x / vn, `шаг ${i}: ${JSON.stringify(v)}`).toBeGreaterThan(0.4)
        expect(v.z, `шаг ${i}: ${JSON.stringify(v)}`).toBeGreaterThan(0.5 * vt)
        return
      }
    }
    expect.unreachable(`мяч не отскочил: ${JSON.stringify(tw.ball.translation())}`)
  })
})
