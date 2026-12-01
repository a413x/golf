/**
 * Сплайн-детали Kenney и петля на настоящем Rapier в node: мир — как в игре (scene/test-world.ts:
 * сетки пола и бортиков из геометрии моделей, ведение мяча по петле core/loop.ts).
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

const t = (type: string, x: number, z: number, rot = 0) => ({ type, cell: [x, z], rot })

function build(id: string, tiles: ReturnType<typeof t>[]) {
  return buildCourse(
    LevelSchema.parse({
      version: 1,
      id,
      name: id,
      par: 3,
      start: { cell: [0, 0] },
      tiles: [...tiles, t('hole-square', 8, 0)],
      elements: [],
    }),
    TILE_CATALOG,
    R,
  )
}

/**
 * Удар со старта вдоль +z. Итог: где мяч остановился, самая большая высота и был ли мяч за деталью
 * (z > 5,5) на полосе exitX — после неё он может отскочить от тупика и укатиться назад.
 */
function shoot(course: ReturnType<typeof build>, speed: number, exitX = 0) {
  const tw = makeCourseWorld(course)
  for (let i = 0; i < 10; i++) tw.step()
  tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
  let maxY = 0
  let passed = false
  for (let i = 0; i < 900; i++) {
    tw.step()
    const q = tw.ball.translation()
    maxY = Math.max(maxY, q.y)
    if (q.z > 5.5 && Math.abs(q.x - exitX) < 0.45 && q.y > 0) passed = true
    if (tw.ball.translation().y < -1) break
  }
  const p = tw.ball.translation()
  return { end: { x: p.x, y: p.y, z: p.z }, maxY, passed }
}

describe('петля', () => {
  // Петля с входом из (0, 3): после неё мяч на соседней полосе x = −1, дальше вдоль +z.
  const course = build('loop', [
    t('end', 0, 0, 180),
    t('straight', 0, 1),
    t('straight', 0, 2),
    t('straight', 0, 3),
    t('loop', 0, 4),
    t('straight', -1, 4),
    t('straight', -1, 5),
    t('straight', -1, 6),
    t('end', -1, 7),
  ])

  it('занимает две клетки на входе и две на выходе', () => {
    const loop = course.tiles.find((x) => x.type === 'loop')!
    expect(loop.covers).toEqual([
      [-1, 2],
      [-1, 3],
      [0, 4],
      [0, 5],
    ])
    expect(course.loops).toHaveLength(1)
  })

  it.each([12, 15, 20, 25])(
    'удар %d м/с: мяч проходит петлю и выезжает на соседнюю полосу',
    (speed) => {
      const { end, maxY } = shoot(course, speed)
      expect(maxY).toBeGreaterThan(3.7)
      expect(end.x, JSON.stringify(end)).toBeLessThan(-0.55)
      expect(end.z).toBeGreaterThan(3.5)
      expect(end.y).toBeGreaterThan(0)
    },
  )

  it.each([6, 8])('удар %d м/с: скорости не хватает, мяч скатывается назад', (speed) => {
    const { end, maxY } = shoot(course, speed)
    expect(maxY).toBeLessThan(3.7)
    expect(Math.abs(end.x)).toBeLessThan(0.45)
    expect(end.z).toBeLessThan(4)
    expect(end.y).toBeGreaterThan(0)
  })
})

describe('сплайн-дорожки', () => {
  const piece = (type: string, exitX = 0) =>
    build(type, [
      t('end', 0, 0, 180),
      t('straight', 0, 1),
      t(type, 0, 2),
      t('straight', exitX, 6),
      t('straight', exitX, 7),
      t('end', exitX, 8),
    ])

  it.each([
    ['spline-straight', 0, [6, 8, 12]],
    ['spline-curve', -2, [8, 12, 18]],
    ['spline-bump-down', 0, [8, 12]],
    ['spline-bump-up', 0, [8]],
  ] as const)('%s: мяч проходит деталь и выезжает на следующую клетку', (type, exitX, speeds) => {
    const course = piece(type, exitX)
    for (const speed of speeds) {
      const { end, passed } = shoot(course, speed, exitX)
      expect(passed, `${speed} м/с: мяч в ${JSON.stringify(end)}`).toBe(true)
      expect(end.y, `${speed} м/с: ${JSON.stringify(end)}`).toBeGreaterThan(0)
    }
  })
})
