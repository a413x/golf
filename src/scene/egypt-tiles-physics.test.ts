/**
 * Египетские тайлы Kenney на настоящем Rapier в node: мир — как в игре (scene/test-world.ts).
 * Прямые тайлы — на дорожке вдоль +z (проверяемый тайл в клетке z = 2), повороты — на маршруте,
 * который через них поворачивает. Мяч проходит проезды и не проваливается, стенки и башни держат.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCourse, floorHeightAt, type Course } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import type { Cell } from '../core/math'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

type TileSpec = { type: string; cell: Cell; rot: number }

function course(id: string, start: Cell, tiles: TileSpec[]): Course {
  const level = LevelSchema.parse({
    version: 1,
    id,
    name: id,
    par: 3,
    start: { cell: start },
    tiles: [...tiles, { type: 'hole-square', cell: [6, 6], rot: 0 }],
    elements: [],
  })
  return buildCourse(level, TILE_CATALOG, R)
}

const t = (type: string, x: number, z: number, rot = 0): TileSpec => ({ type, cell: [x, z], rot })

/** Мяч из точки (x, z) пущен со скоростью (vx, vz). Итог: где остановился и самый низкий зазор. */
function roll(c: Course, [x, z]: readonly [number, number], vx: number, vz: number) {
  const tw = makeCourseWorld(c)
  tw.ball.setTranslation({ x, y: floorHeightAt(c, x, z)! + R, z }, true)
  for (let i = 0; i < 5; i++) tw.step()
  tw.ball.setLinvel({ x: vx, y: 0, z: vz }, true)
  let minGap = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < 360; i++) {
    tw.step()
    const p = tw.ball.translation()
    maxZ = Math.max(maxZ, p.z)
    const f = floorHeightAt(c, p.x, p.z)
    if (f !== null) minGap = Math.min(minGap, p.y - R - f)
  }
  const p = tw.ball.translation()
  return { end: { x: p.x, y: p.y, z: p.z }, minGap, maxZ }
}

const lane = (type: string) =>
  course(
    `lane-${type}`,
    [0, 0],
    [
      t('end', 0, 0, 180),
      t('straight', 0, 1),
      t(type, 0, 2),
      t('straight', 0, 3),
      t('straight', 0, 4),
      t('end', 0, 5),
    ],
  )

describe('египетские тайлы на прямой', () => {
  const passable: [string, number][] = [
    ['castle', 0],
    ['bump-down-walls', 0],
    ['bump-down-walls', 0.25],
    ['narrow-square', 0],
    ['split-start', 0.2],
    ['split-start', -0.2],
    ['walls-to-open', 0],
  ]
  it.each(passable)('%s (x = %d): мяч проезжает клетку и не проваливается', (type, x) => {
    const c = lane(type)
    // Медленный мяч в яме bump-down-walls застревает — так и задумано; проверяем проезд с 4 м/с.
    for (const speed of [4, 6, 10]) {
      const { maxZ, minGap, end } = roll(c, [x, 0.6], 0, speed)
      expect(maxZ, `${speed} м/с: мяч в ${JSON.stringify(end)}`).toBeGreaterThan(2.6)
      expect(minGap, `${speed} м/с`).toBeGreaterThan(-0.02)
      expect(end.y).toBeGreaterThan(-0.1)
    }
  })

  const blocked: [string, number][] = [
    ['castle', 0.25],
    ['castle', -0.3],
    ['split-start', 0],
  ]
  it.each(blocked)('%s (x = %d): удар 20 м/с не проходит насквозь', (type, x) => {
    const { maxZ } = roll(lane(type), [x, 0.6], 0, 20)
    expect(maxZ).toBeLessThan(2.6)
  })

  // У narrow-square скосы к бортику: мяч у бортика скос уводит в проход, но внутрь выступа он не заходит.
  it.each([0.3, -0.3])('narrow-square (x = %d): удар 20 м/с не проходит сквозь выступ', (x) => {
    const c = lane('narrow-square')
    const tw = makeCourseWorld(c)
    tw.ball.setTranslation({ x, y: floorHeightAt(c, x, 0.6)! + R, z: 0.6 }, true)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: 20 }, true)
    for (let i = 0; i < 360; i++) {
      tw.step()
      const p = tw.ball.translation()
      if (Math.abs(p.z - 2) < 0.25) expect(Math.abs(p.x), JSON.stringify(p)).toBeLessThan(0.2)
    }
  })
})

describe('повороты', () => {
  // Скруглённый поворот в (0, 2): въезд снизу (−z), выезд влево (−x).
  const round = course(
    'round-corner',
    [0, 0],
    [
      t('end', 0, 0, 180),
      t('straight', 0, 1),
      t('round-corner-a', 0, 2),
      t('straight', -1, 2, 90),
      t('straight', -2, 2, 90),
      t('end', -3, 2, 270),
    ],
  )

  it.each([4, 6, 8])('round-corner-a: мяч на %d м/с поворачивает влево', (speed) => {
    const { end } = roll(round, [0, 0.6], 0, speed)
    expect(end.x, JSON.stringify(end)).toBeLessThan(-0.6)
    expect(Math.abs(end.z - 2)).toBeLessThan(0.45)
    expect(end.y).toBeGreaterThan(0)
  })

  it('round-corner-a: удар 20 м/с не пробивает дугу', () => {
    const { end, maxZ } = roll(round, [0, 0.6], 0, 20)
    expect(maxZ).toBeLessThan(2.5)
    expect(end.y).toBeGreaterThan(0)
  })

  // Большие повороты 2×2 с углом в (0, 0): въезд слева по ряду z = 1, выезд вниз по столбцу x = 1.
  const big = (type: string) =>
    course(
      `big-${type}`,
      [-2, 1],
      [
        t('end', -2, 1, 270),
        t('straight', -1, 1, 90),
        t(type, 0, 0),
        t('straight', 1, -1),
        t('straight', 1, -2),
        t('end', 1, -3, 180),
      ],
    )

  it.each([
    ['round-large-corner', 6],
    ['round-large-corner', 8],
    ['skew-large-corner', 6],
    ['skew-large-corner', 8],
  ] as const)('%s: мяч на %d м/с проходит поворот на 2×2 клетки', (type, speed) => {
    const { end } = roll(big(type), [-1.6, 1], speed, 0)
    expect(end.z, JSON.stringify(end)).toBeLessThan(-0.5)
    expect(Math.abs(end.x - 1)).toBeLessThan(0.45)
    expect(end.y).toBeGreaterThan(0)
  })

  it.each(['round-large-corner', 'skew-large-corner'])(
    '%s: удар 20 м/с не вылетает за стенки',
    (type) => {
      const { end } = roll(big(type), [-1.6, 1], 20, 0)
      expect(end.y).toBeGreaterThan(0)
    },
  )
})
