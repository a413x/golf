/**
 * «Финал» (10-finale) на настоящем Rapier: трасса без бортиков, второй удар от угла влево через
 * бустер на горку к приподнятой лунке без бортика. Бустер — как booster.element.tsx.
 * Мир — как в игре (scene/test-world.ts); мельница в этом мире не моделируется.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  BOOSTER_KICK,
  boosterDirection,
  boosterZone,
  boostVelocity,
  inBoosterZone,
} from '../core/booster'
import { buildCourse, floorHeightAt, isInCup } from '../core/course'
import type { Booster } from '../core/elements/booster'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

const level = LevelSchema.parse(levelFiles.find(([path]) => path.includes('10-finale'))![1])
const course = buildCourse(level, TILE_CATALOG, R)
const booster = level.elements.find((e): e is Booster => e.kind === 'booster')!
const zone = boosterZone(booster, course.tiles)
const dir = boosterDirection(booster.dir)

function world() {
  let inside = false
  return makeCourseWorld(course, ({ ball }) => {
    const p = ball.translation()
    const was = inside
    inside = inBoosterZone(zone, [p.x, p.y, p.z], R)
    if (!inside) return
    const kick = was ? 0 : BOOSTER_KICK
    const r = boostVelocity(ball.linvel(), ball.angvel(), dir, booster.targetSpeed, R, kick)
    if (!r.boosted) return
    ball.setLinvel(r.linvel, true)
    ball.setAngvel(r.angvel, true)
  })
}

/** Удар из клетки угла (0, 3) влево. Итог: в лунке, упал или где остановился. */
function fromCorner(speed: number): 'holed' | 'fell' | 'stopped' {
  const tw = world()
  tw.ball.setTranslation({ x: 0, y: floorHeightAt(course, 0, 3)! + R, z: 3 }, true)
  for (let i = 0; i < 5; i++) tw.step()
  tw.ball.setLinvel({ x: -speed, y: 0, z: 0 }, true)
  for (let i = 0; i < 900; i++) {
    tw.step()
    const p = tw.ball.translation()
    const v = tw.ball.linvel()
    if (isInCup(course, [p.x, p.y, p.z]) && Math.hypot(v.x, v.z) < 0.5) return 'holed'
    if (p.y < -0.5) return 'fell'
  }
  return 'stopped'
}

describe('«Финал»: без бортиков', () => {
  it.each([1.5, 2, 2.5, 3, 3.5, 5])(
    'умеренный удар %d м/с от угла: бустер завозит мяч на горку, мяч останавливается в лунке',
    (speed) => {
      expect(fromCorner(speed)).toBe('holed')
    },
  )

  it.each([8, 12])(
    'сильный удар %d м/с от угла: мяч проскакивает лунку и падает с площадки',
    (speed) => {
      expect(fromCorner(speed)).toBe('fell')
    },
  )

  it('со старта сильный удар улетает за край угла: бортиков нет', () => {
    const tw = world()
    for (let i = 0; i < 10; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: 6 }, true)
    for (let i = 0; i < 900 && tw.ball.translation().y > -0.5; i++) tw.step()
    expect(tw.ball.translation().y).toBeLessThan(-0.4)
  })
})
