/**
 * Трамплин и обрыв на настоящем Rapier в node. Мир трассы — как в игре (scene/test-world.ts:
 * подъём по горке и потолок полёта, как в Ball.tsx). Дорожка вдоль +z: старт, прямая,
 * трамплин `jump` (кромка клина на z = 2,25), обрыв `gap` (проём z 2,75…3,25, x −0,2…0,2),
 * прямые и тупик. В конце — уровень «Трамплин», где обрывы — пустые клетки между островами.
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
import { buildCourse, degToRad, floorHeightAt } from '../core/course'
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
 * после взлёта с трамплина, где он упал ниже трассы, самую большую высоту полёта и где остановился.
 */
function shoot(speed: number, deg = 0) {
  const tw = makeCourseWorld(course)
  for (let i = 0; i < 10; i++) tw.step()
  const a = degToRad(deg)
  tw.ball.setLinvel({ x: Math.sin(a) * speed, y: 0, z: Math.cos(a) * speed }, true)
  let airborne = false
  let landed: number | null = null
  let fellAt: { x: number; z: number } | null = null
  let maxY = -Infinity
  for (let i = 0; i < 600; i++) {
    tw.step()
    const p = tw.ball.translation()
    const floor = floorHeightAt(course, p.x, p.z)
    const gap = floor === null ? Infinity : p.y - floor - R
    if (p.z > 2.25 && gap > 0.02) airborne = true
    if (airborne && landed === null && gap < 0.005) landed = p.z
    maxY = Math.max(maxY, p.y)
    if (p.y < -0.5) {
      fellAt = { x: p.x, z: p.z }
      break
    }
  }
  const p = tw.ball.translation()
  return { landed, fellAt, maxY, end: { x: p.x, y: p.y, z: p.z } }
}

describe('трамплин и обрыв', () => {
  it.each([5, 6])('слабый удар %d м/с не перелетает обрыв: мяч проваливается в проём', (speed) => {
    const { fellAt } = shoot(speed)
    expect(fellAt).not.toBeNull()
    expect(Math.abs(fellAt!.x)).toBeLessThan(0.25)
  })

  it.each([7, 8, 10])('удар %d м/с: мяч взлетает с трамплина и перелетает обрыв', (speed) => {
    const { landed } = shoot(speed)
    expect(landed, 'мяч не приземлился за обрывом').not.toBeNull()
    expect(landed!).toBeGreaterThan(GAP_END)
  })

  // Плейтест: мяч врезался в невидимое продолжение бортиков. Невидимых стенок и потолка над
  // трамплином нет: удар максимальной силы честно уносит мяч за трассу — это аут.
  it.each([-10, 0, 10])(
    'удар максимальной силы под %d°: мяч взлетает высоко и улетает за трассу',
    (deg) => {
      const { fellAt, maxY } = shoot(C.shot.maxSpeed, deg)
      expect(maxY).toBeGreaterThan(0.6)
      expect(fellAt, 'мяч остался на трассе').not.toBeNull()
      const { min, max } = course.bounds
      const outside =
        fellAt!.x < min[0] || fellAt!.x > max[0] || fellAt!.z < min[2] || fellAt!.z > max[2]
      expect(outside, `мяч упал в ${JSON.stringify(fellAt)}`).toBe(true)
    },
    30_000,
  )
})

/**
 * Уровень «Трамплин»: старт справа внизу, трамплин влево через обрыв в клетку, скошенный поворот
 * вверх, клетка без бортиков с вращающимся блоком (в этом мире препятствий нет), поворот вправо,
 * бустер, трамплин через второй обрыв в две клетки, скошенный поворот к лунке. Обрывы — пустые клетки.
 */
describe('уровень «Трамплин» (08-jump)', () => {
  const level = LevelSchema.parse(levelFiles.find(([path]) => path.includes('08-jump'))![1])
  const jump = buildCourse(level, TILE_CATALOG, R)
  const booster = level.elements.find((e): e is Booster => e.kind === 'booster')!
  const zone = boosterZone(booster, jump.tiles)
  const dir = boosterDirection(booster.dir)

  /** Мир уровня с бустером, как booster.element.tsx. */
  function world() {
    let inside = false
    return makeCourseWorld(jump, ({ ball }) => {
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

  /** Удар со старта влево (−x); мяч катится, пока не остановится или не упадёт. */
  function shootFromStart(speed: number) {
    const tw = world()
    for (let i = 0; i < 10; i++) tw.step()
    tw.ball.setLinvel({ x: -speed, y: 0, z: 0 }, true)
    for (let i = 0; i < 900; i++) {
      tw.step()
      if (tw.ball.translation().y < -0.5) break
    }
    const p = tw.ball.translation()
    return { x: p.x, y: p.y, z: p.z }
  }

  it('слабый удар 5 м/с не перелетает первый обрыв', () => {
    expect(shootFromStart(5).y).toBeLessThan(-0.4)
  })

  // Дальше мяч может честно вылететь и позже (бустер со вторым трамплином, конец трассы): здесь
  // проверяется только первый обрыв — пустая клетка x = 3 у старта.
  it.each([7, 8, 10, 12])('удар %d м/с перелетает первый обрыв', (speed) => {
    const end = shootFromStart(speed)
    const inFirstGap = end.y < 0 && Math.abs(end.z) < 0.6 && end.x > 2.4 && end.x < 3.6
    expect(inFirstGap, `мяч в ${JSON.stringify(end)}`).toBe(false)
  })

  it.each([1, 2, 3, 4, 5])(
    'мяч, въехавший в бустер на %d м/с, перелетает широкий второй обрыв и не скатывается в него обратно',
    (speed) => {
      const tw = world()
      const x = 0.6
      tw.ball.setTranslation({ x, y: floorHeightAt(jump, x, 2)! + R, z: 2 }, true)
      for (let i = 0; i < 5; i++) tw.step()
      tw.ball.setLinvel({ x: speed, y: 0, z: 0 }, true)
      for (let i = 0; i < 900; i++) tw.step()
      const p = tw.ball.translation()
      // На последнем острове за обрывом в две клетки: прямая (5, 2), поворот (6, 2), лунка (6, 3).
      expect(p.x, `мяч в ${JSON.stringify(p)}`).toBeGreaterThan(4.5)
      expect(p.y).toBeGreaterThan(-0.1)
    },
  )
})
