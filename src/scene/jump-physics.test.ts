/**
 * Трамплин и обрыв на настоящем Rapier в node. Мир трассы — как в игре (scene/test-world.ts:
 * подъём по горке и потолок полёта, как в Ball.tsx). Дорожка вдоль +z: старт, прямая,
 * трамплин `jump` (кромка клина на z = 2,25), обрыв `gap` (проём z 2,75…3,25, x −0,2…0,2),
 * прямые и тупик.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCourse, degToRad, flightCeilingAt, floorHeightAt } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

const tile = (type: string, z: number, rot = 0) => ({ type, cell: [0, z], rot })
const level = LevelSchema.parse({
  version: 1,
  id: 'jump-lane',
  name: 'Трамплин',
  par: 3,
  strokeLimit: 8,
  start: { cell: [0, 0] },
  tiles: [
    tile('end', 0, 180),
    tile('straight', 1),
    tile('jump', 2),
    tile('gap', 3),
    tile('straight', 4),
    tile('straight', 5),
    tile('straight', 6),
    tile('end', 7),
    // Лунка в стороне: дорожке она не мешает.
    { type: 'hole-square', cell: [3, 0], rot: 0 },
  ],
  elements: [],
})
const course = buildCourse(level, TILE_CATALOG, R)
/** Дальний край проёма обрыва. */
const GAP_END = 3.25

/**
 * Удар со старта: скорость speed под углом deg от +z. Возвращает, где мяч впервые коснулся пола
 * после взлёта с трамплина, провалился ли он, самый большой подъём над потолком и где остановился.
 */
function shoot(speed: number, deg = 0) {
  const tw = makeCourseWorld(course)
  for (let i = 0; i < 10; i++) tw.step()
  const a = degToRad(deg)
  tw.ball.setLinvel({ x: Math.sin(a) * speed, y: 0, z: Math.cos(a) * speed }, true)
  let airborne = false
  let landed: number | null = null
  let fellAt: { x: number; z: number } | null = null
  let overCeiling = -Infinity
  for (let i = 0; i < 600; i++) {
    tw.step()
    const p = tw.ball.translation()
    const floor = floorHeightAt(course, p.x, p.z)
    const gap = floor === null ? Infinity : p.y - floor - R
    if (p.z > 2.25 && gap > 0.02) airborne = true
    if (airborne && landed === null && gap < 0.005) landed = p.z
    const ceiling = flightCeilingAt(course, p.x, p.z)
    if (ceiling !== null) overCeiling = Math.max(overCeiling, p.y - ceiling)
    if (p.y < -0.5) {
      fellAt = { x: p.x, z: p.z }
      break
    }
  }
  const p = tw.ball.translation()
  return { landed, fellAt, overCeiling, end: { x: p.x, y: p.y, z: p.z } }
}

describe('трамплин и обрыв', () => {
  it.each([5, 6])('слабый удар %d м/с не перелетает обрыв: мяч проваливается в проём', (speed) => {
    const { fellAt } = shoot(speed)
    expect(fellAt).not.toBeNull()
    expect(Math.abs(fellAt!.x)).toBeLessThan(0.25)
  })

  it.each([7, 8, 10, 15, 20])(
    'удар %d м/с: мяч взлетает с трамплина и перелетает обрыв',
    (speed) => {
      const { landed } = shoot(speed)
      expect(landed, 'мяч не приземлился за обрывом').not.toBeNull()
      expect(landed!).toBeGreaterThan(GAP_END)
    },
  )

  it.each([-20, -10, 0, 10, 20])(
    'удар максимальной силы под %d°: мяч не улетает с трассы, выше потолка не поднимается',
    (deg) => {
      const { fellAt, overCeiling, end } = shoot(C.shot.maxSpeed, deg)
      // Провалиться можно только в проём обрыва (например, после отскока от тупика).
      if (fellAt) {
        expect(Math.abs(fellAt.x), `мяч упал в ${JSON.stringify(fellAt)}`).toBeLessThan(0.3)
        expect(fellAt.z).toBeGreaterThan(2.6)
        expect(fellAt.z).toBeLessThan(3.6)
      } else {
        expect(Math.abs(end.x)).toBeLessThan(0.5)
        expect(end.z).toBeGreaterThan(-0.5)
        expect(end.z).toBeLessThan(7.5)
      }
      // Шаг физики — 1/60 с: за шаг мяч может чуть зайти за потолок.
      expect(overCeiling).toBeLessThan(0.02)
    },
    30_000,
  )
})

describe('уровень «Трамплин» (08-jump)', () => {
  const jump = buildCourse(
    LevelSchema.parse(levelFiles.find(([path]) => path.includes('08-jump'))![1]),
    TILE_CATALOG,
    R,
  )

  it('удар 8 м/с со старта перелетает обрыв, проходит поворот и останавливается на трассе', () => {
    const tw = makeCourseWorld(jump)
    for (let i = 0; i < 10; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: 8 }, true)
    for (let i = 0; i < 600; i++) tw.step()
    const p = tw.ball.translation()
    // За поворотом, на мостике к лунке (или в ней).
    expect(p.x).toBeLessThan(-0.5)
    expect(p.y).toBeGreaterThan(-0.1)
  })

  it.each([10, 12, 15])(
    'удар %d м/с перелетает обрыв (перебор силы может унести мяч в воду за поворотом)',
    (speed) => {
      const tw = makeCourseWorld(jump)
      for (let i = 0; i < 10; i++) tw.step()
      tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
      let crossed = false
      for (let i = 0; i < 600; i++) {
        tw.step()
        const p = tw.ball.translation()
        if (p.z > GAP_END + 0.1 && p.y > 0) crossed = true
        if (p.y < -0.5) break
      }
      expect(crossed).toBe(true)
    },
  )
})
