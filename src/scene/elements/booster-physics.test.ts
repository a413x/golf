/**
 * Бустер и горка уровня 4 на настоящем Rapier в node (F-32, N-21). Трасса собирается как в игре
 * (scene/test-world.ts), бустер работает как booster.element.tsx: пока мяч касается зоны
 * (так срабатывает сенсор), перед шагом скорость вдоль направления доводится до targetSpeed.
 *
 * Уровень 4: прямая вдоль +z, в повороте бустер вправо (+x), за ним горка `ramp` на 0,5 м
 * и приподнятая площадка с лункой.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { boosterDirection, boosterZone, boostVelocity, inBoosterZone } from '../../core/booster'
import { buildCourse, degToRad, floorHeightAt, rotateY, type Course } from '../../core/course'
import type { Booster } from '../../core/elements/booster'
import { LevelSchema } from '../../core/level-schema'
import { levelFiles } from '../../core/levels'
import { DEFAULT_PHYSICS_CONFIG as C } from '../../core/physics-config'
import { makeCourseWorld, type TestWorld } from '../test-world'
import { RAISED, TILE_CATALOG } from '../tiles/catalog'

const R = C.ball.radius
/** Допустимый зазор между мячом и полом при качении, м (как в course-physics.test.ts). */
const MAX_GAP = 0.003

beforeAll(async () => {
  await RAPIER.init()
})

const level = LevelSchema.parse(levelFiles.find(([path]) => path.includes('04-booster'))![1])
const course = buildCourse(level, TILE_CATALOG, R)
const booster = level.elements.find((e): e is Booster => e.kind === 'booster')!
const zone = boosterZone(booster, course.tiles)
const dir = boosterDirection(booster.dir)

/** Мир уровня; с бустером — шаг как у booster.element.tsx. */
function world(withBooster: boolean) {
  let entered = false
  const tw = makeCourseWorld(course, ({ ball }) => {
    const p = ball.translation()
    if (!withBooster || !inBoosterZone(zone, [p.x, p.y, p.z], R)) return
    entered = true
    const r = boostVelocity(ball.linvel(), ball.angvel(), dir, booster.targetSpeed, R)
    if (!r.boosted) return
    ball.setLinvel(r.linvel, true)
    ball.setAngvel(r.angvel, true)
  })
  return { ...tw, entered: () => entered }
}

/** Удар со старта: скорость speed под углом deg от +z. Катим, пока мяч не остановится. */
function shoot(tw: TestWorld, speed: number, deg = 0, onStep?: () => void) {
  for (let i = 0; i < 10; i++) tw.step()
  const a = degToRad(deg)
  tw.ball.setLinvel({ x: Math.sin(a) * speed, y: 0, z: Math.cos(a) * speed }, true)
  let slow = 0
  for (let i = 0; i < 1200; i++) {
    tw.step()
    onStep?.()
    const v = tw.ball.linvel()
    if (Math.hypot(v.x, v.y, v.z) < C.stop.speedThreshold) {
      if (++slow >= C.stop.steps) break
    } else slow = 0
  }
  const p = tw.ball.translation()
  return { x: p.x, y: p.y, z: p.z }
}

/** Мяч на приподнятой площадке за горкой (центр выше середины подъёма). */
const onPlateau = (p: { y: number }) => p.y > RAISED

describe('бустер разгоняет мяч и завозит на горку (F-32)', () => {
  it.each([3.6, 4.2, 5, 6, 7.5])(
    'удар %d м/с: на выходе из бустера скорость вдоль него ≈ targetSpeed, мяч на площадке',
    (speed) => {
      const tw = world(true)
      let inside = false
      let exitSpeed = 0
      const end = shoot(tw, speed, 0, () => {
        const p = tw.ball.translation()
        const now = inBoosterZone(zone, [p.x, p.y, p.z], R)
        if (inside && !now && exitSpeed === 0) {
          const v = tw.ball.linvel()
          exitSpeed = v.x * dir[0] + v.z * dir[2]
        }
        inside = now
      })
      expect(tw.entered(), 'мяч не доехал до бустера').toBe(true)
      // Последний разгон — до шага, на шаге немного съедают трение и сопротивление качению;
      // быстрый мяч ещё и сохраняет скорость вдоль прямой и чиркает по бортику поворота.
      expect(exitSpeed / booster.targetSpeed).toBeGreaterThan(0.92)
      expect(exitSpeed / booster.targetSpeed).toBeLessThanOrEqual(1.001)
      expect(onPlateau(end), `мяч остановился в ${JSON.stringify(end)}`).toBe(true)
    },
  )

  it('скорость на выходе не зависит от того, как медленно мяч въехал', () => {
    const exits = [3.4, 3.8, 4.6].map((speed) => {
      const tw = world(true)
      let inside = false
      let exit = 0
      shoot(tw, speed, 0, () => {
        const p = tw.ball.translation()
        const now = inBoosterZone(zone, [p.x, p.y, p.z], R)
        if (inside && !now && exit === 0) exit = tw.ball.linvel().x
        inside = now
      })
      return exit
    })
    for (const e of exits) expect(e).toBeCloseTo(exits[0]!, 1)
  })
})

describe('без бустера горку не взять', () => {
  it.each([3.6, 4.2, 5, 6, 7.5])('удар %d м/с: мяч скатывается обратно', (speed) => {
    const end = shoot(world(false), speed)
    expect(onPlateau(end), `мяч остановился в ${JSON.stringify(end)}`).toBe(false)
  })

  it('ни один удар со старта (3–25 м/с, ±20°) не завозит мяч на площадку', () => {
    const won: string[] = []
    for (let deg = -20; deg <= 20; deg += 5) {
      for (let speed = 3; speed <= 25; speed += 2) {
        if (onPlateau(shoot(world(false), speed, deg))) won.push(`${speed} м/с, ${deg}°`)
      }
    }
    expect(won).toEqual([])
  }, 60_000)
})

/**
 * Зазор между мячом и полом: расстояние от центра до поверхности минус радиус. На горке —
 * до ломаной профиля в плоскости тайла (по нормали, а не по вертикали).
 */
function gap(c: Course, x: number, y: number, z: number): number {
  const cell = [Math.round(x), Math.round(z)]
  const tile = c.tiles.find((t) => t.cell[0] === cell[0] && t.cell[1] === cell[1])!
  const base = tile.position[1] + 0.063
  if (!tile.slope) return y - floorHeightAt(c, x, z)! - R
  const [, , lz] = rotateY([x - tile.position[0], 0, z - tile.position[2]], -tile.yaw)
  const py = y - base
  let best = Infinity
  for (let i = 1; i < tile.slope.length; i++) {
    const [z0, y0] = tile.slope[i - 1]!
    const [z1, y1] = tile.slope[i]!
    const dz = z1 - z0
    const dy = y1 - y0
    const t = Math.min(1, Math.max(0, ((lz - z0) * dz + (py - y0) * dy) / (dz * dz + dy * dy)))
    best = Math.min(best, Math.hypot(lz - z0 - t * dz, py - y0 - t * dy))
  }
  return best - R
}

/** Пускаем мяч катиться из точки (x, z) вдоль x со скоростью vx и меряем наибольший зазор в [x0, x1]. */
function maxGap(x: number, vx: number, x0: number, x1: number) {
  const tw = makeCourseWorld(course)
  const z = 3
  tw.ball.setTranslation({ x, y: floorHeightAt(course, x, z)! + R, z }, true)
  for (let i = 0; i < 5; i++) tw.step()
  tw.ball.setLinvel({ x: vx, y: 0, z: 0 }, true)
  tw.ball.setAngvel({ x: 0, y: 0, z: -vx / R }, true)
  let worst = 0
  let where = 0
  for (let i = 0; i < 240; i++) {
    tw.step()
    const p = tw.ball.translation()
    if (Math.sign(tw.ball.linvel().x) !== Math.sign(vx)) break
    if (p.x < x0 || p.x > x1) continue
    const g = gap(course, p.x, p.y, p.z)
    if (g > worst) {
      worst = g
      where = p.x
    }
  }
  return { worst, where }
}

describe('стыки горки с ровным полом (N-21)', () => {
  // Горка от x = 0,5 (подножие, стык с поворотом) до x = 1,5 (верх, стык с площадкой).
  it.each([3.5, 4.5, 5.5])(
    'вверх %d м/с: мяч не отрывается ни на подножии, ни на горке, ни на верхнем стыке',
    (speed) => {
      const { worst, where } = maxGap(0.1, speed, 0.2, 2.4)
      expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
        MAX_GAP,
      )
    },
  )

  it.each([7, 10, 15, 25])('вверх %d м/с: на подножии (вогнутый стык) не подскакивает', (speed) => {
    const { worst, where } = maxGap(0.1, speed, 0.2, 1.0)
    expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
      MAX_GAP,
    )
  })

  it.each([0.3, 1, 2])(
    'вниз с площадки %d м/с: съезжает без подскоков до ровного пола',
    (speed) => {
      const { worst, where } = maxGap(2.4, -speed, 0.2, 2.4)
      expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
        MAX_GAP,
      )
    },
  )
})
