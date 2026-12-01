/**
 * Бустер и горка уровня 4 на настоящем Rapier в node (F-32, N-21). Трасса собирается как в игре
 * (scene/test-world.ts), бустер работает как booster.element.tsx: пока мяч касается зоны
 * (так срабатывает сенсор), перед шагом скорость вдоль направления доводится до targetSpeed.
 *
 * Уровень 4: прямая вдоль +z, поворот со срезанным углом (`skew-corner`) уводит мяч влево (−x),
 * за поворотом бустер в сторону −x, горка `ramp` на 0,5 м (подножие x = −1,5, верх x = −2,5)
 * и приподнятая площадка с лункой.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  BOOSTER_KICK,
  boosterDirection,
  boosterZone,
  boostVelocity,
  inBoosterZone,
} from '../../core/booster'
import { buildCourse, degToRad, floorHeightAt, rotateY, type Course } from '../../core/course'
import type { Booster } from '../../core/elements/booster'
import { LevelSchema } from '../../core/level-schema'
import { levelFiles } from '../../core/levels'
import { DEFAULT_PHYSICS_CONFIG as C } from '../../core/physics-config'
import { makeCourseWorld, type TestWorld } from '../test-world'
import { LID_GAP, RAISED, TILE_CATALOG } from '../tiles/catalog'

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
  let inside = false
  const tw = makeCourseWorld(course, ({ ball }) => {
    const p = ball.translation()
    const was = inside
    inside = inBoosterZone(zone, [p.x, p.y, p.z], R)
    if (!withBooster || !inside) return
    entered = true
    // Как booster.element.tsx: на шаге въезда — разовый толчок.
    const kick = was ? 0 : BOOSTER_KICK
    const r = boostVelocity(ball.linvel(), ball.angvel(), dir, booster.targetSpeed, R, kick)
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

/**
 * Мяч на приподнятой площадке за горкой (дальше верха горки x = −2,5) или в её лунке:
 * в стакане лунки центр мяча ниже уровня площадки.
 */
const onPlateau = (p: { x: number; y: number }) => p.x < -2.5 && p.y > RAISED - 0.2

/**
 * Пускаем мяч из клетки поворота катиться к бустеру вдоль −x со скоростью speed (с качением)
 * и ждём остановки. onStep вызывается после каждого шага.
 */
function rollToBooster(tw: TestWorld, speed: number, onStep?: () => void) {
  const x = -0.2
  const z = 3
  tw.ball.setTranslation({ x, y: floorHeightAt(course, x, z)! + R, z }, true)
  for (let i = 0; i < 5; i++) tw.step()
  tw.ball.setLinvel({ x: -speed, y: 0, z: 0 }, true)
  tw.ball.setAngvel({ x: 0, y: 0, z: speed / R }, true)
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

/** Скорость вдоль бустера в момент выхода мяча из его зоны. */
function exitSpeed(tw: TestWorld, speed: number) {
  let inside = false
  let exit = 0
  const end = rollToBooster(tw, speed, () => {
    const p = tw.ball.translation()
    const now = inBoosterZone(zone, [p.x, p.y, p.z], R)
    if (inside && !now && exit === 0) {
      const v = tw.ball.linvel()
      exit = v.x * dir[0] + v.z * dir[2]
    }
    inside = now
  })
  return { exit, end }
}

describe('бустер разгоняет мяч и завозит на горку (F-32)', () => {
  it.each([1, 2, 3, 4])(
    'въезд %d м/с: на выходе скорость вдоль бустера ≈ max(targetSpeed, въезд + толчок), мяч на площадке',
    (speed) => {
      const tw = world(true)
      const { exit, end } = exitSpeed(tw, speed)
      expect(tw.entered(), 'мяч не доехал до бустера').toBe(true)
      // Скорость на въезде чуть меньше пущенной: до бустера мяч немного катится.
      const expected = Math.max(booster.targetSpeed, speed + BOOSTER_KICK)
      // Последний разгон — до шага, на шаге немного съедают трение и сопротивление качению.
      // Пущенная скорость до бустера падает на ~0,3 м/с: от неё и запас.
      expect(exit / expected).toBeGreaterThan(0.85)
      expect(exit / expected).toBeLessThanOrEqual(1.001)
      expect(onPlateau(end), `мяч остановился в ${JSON.stringify(end)}`).toBe(true)
    },
  )

  it('быстрый мяч бустер тоже ускоряет', () => {
    const speed = 7
    const { exit } = exitSpeed(world(true), speed)
    expect(exit).toBeGreaterThan(speed)
  })

  it('медленный мяч выходит с одной и той же скоростью, как бы медленно ни въехал', () => {
    // Въезд медленнее targetSpeed − толчок: на выходе всегда targetSpeed.
    const exits = [1, 1.5, 2].map((speed) => exitSpeed(world(true), speed).exit)
    // Разброс в пределах 7%: медленный мяч дольше в зоне и чуть больше теряет на последнем шаге.
    for (const e of exits) expect(Math.abs(e - exits[0]!) / exits[0]!).toBeLessThan(0.07)
  })

  it.each([5, 6, 7])(
    'удар со старта %d м/с: через поворот и бустер мяч заезжает на горку',
    (speed) => {
      const end = shoot(world(true), speed)
      expect(onPlateau(end), `мяч остановился в ${JSON.stringify(end)}`).toBe(true)
    },
  )
})

/**
 * Без бустера медленный мяч горку не берёт. Сильный удар со старта заезжает и без бустера:
 * диагональный бортик поворота (`skew-corner`, плейтест 2026-12-01) почти без потерь переводит
 * удар в сторону горки — бустер на этом уровне помогает, а не обязателен.
 */
describe('без бустера медленный мяч горку не берёт', () => {
  it.each([1, 2, 3])('въезд %d м/с: мяч скатывается обратно', (speed) => {
    const end = rollToBooster(world(false), speed)
    expect(onPlateau(end), `мяч остановился в ${JSON.stringify(end)}`).toBe(false)
  })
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
  // Горка от x = −1,5 (подножие, стык с клеткой бустера) до x = −2,5 (верх, стык с площадкой).
  // Профиль S-образный: до середины (x = −2) вогнутый, дальше выпуклый.
  it.each([3.5, 4.5])(
    'вверх %d м/с: мяч заезжает плавно, на гребне подскок не больше 2 см',
    (speed) => {
      const { worst, where } = maxGap(-0.9, -speed, -3.4, -1.2)
      expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
        0.02,
      )
    },
  )

  it.each([4.5, 5.5, 7])('вверх %d м/с: на вогнутой части подножия не подскакивает', (speed) => {
    const { worst, where } = maxGap(-0.9, -speed, -1.8, -1.2)
    expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
      MAX_GAP,
    )
  })

  // Быстрый мяч честно взлетает на выпуклом верху; невидимый потолок (LID_GAP над полом)
  // не даёт ему улететь за трассу. На большой скорости мяч на шаг заходит в толстый потолок,
  // но его центр остаётся ниже низа потолка: насквозь мяч не пройдёт.
  it.each([5.5, 10, 15, 20, 25])('вверх %d м/с: мяч не поднимается выше потолка', (speed) => {
    const { worst, where } = maxGap(-0.9, -speed, -3.4, -1.2)
    expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
      LID_GAP - R,
    )
  })

  // Плейтест: на максимальной силе удара мяч врезался в подножие горки и скатывался назад.
  it.each([8, 12, 15, 18, 22, 25])('вверх %d м/с: мяч заезжает на площадку', (speed) => {
    const tw = makeCourseWorld(course)
    const z = 3
    tw.ball.setTranslation({ x: -0.9, y: floorHeightAt(course, -0.9, z)! + R, z }, true)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: -speed, y: 0, z: 0 }, true)
    tw.ball.setAngvel({ x: 0, y: 0, z: speed / R }, true)
    let reached = false
    for (let i = 0; i < 60 && !reached; i++) {
      tw.step()
      reached = onPlateau(tw.ball.translation())
    }
    expect(reached, `мяч в ${JSON.stringify(tw.ball.translation())}`).toBe(true)
  })

  // Плейтест: на спуске быстрый мяч бился о потолок вдоль склона и «прилипал» к горке.
  it.each([6, 9, 12])(
    'вниз с площадки %d м/с: мяч слетает с гребня, не теряя скорости',
    (speed) => {
      const tw = makeCourseWorld(course)
      const z = 3
      tw.ball.setTranslation({ x: -3.2, y: floorHeightAt(course, -3.2, z)! + R, z }, true)
      for (let i = 0; i < 5; i++) tw.step()
      tw.ball.setLinvel({ x: speed, y: 0, z: 0 }, true)
      tw.ball.setAngvel({ x: 0, y: 0, z: -speed / R }, true)
      let slowest = Infinity
      for (let i = 0; i < 60 && tw.ball.translation().x < -1.5; i++) {
        tw.step()
        const p = tw.ball.translation()
        if (p.x > -2.5) slowest = Math.min(slowest, tw.ball.linvel().x)
      }
      // Мяч летит над горкой и приземляется на склон, при касании теряя немного скорости.
      // С потолком вдоль склона было 0,3–0,4: удар о потолок гасил большую часть скорости.
      expect(slowest / speed).toBeGreaterThan(0.8)
    },
  )

  it.each([0.3, 1, 2])(
    'вниз с площадки %d м/с: съезжает без подскоков до ровного пола',
    (speed) => {
      const { worst, where } = maxGap(-3.4, speed, -3.4, -1.2)
      expect(worst, `зазор ${(worst * 1000).toFixed(1)} мм у x=${where.toFixed(2)}`).toBeLessThan(
        MAX_GAP,
      )
    },
  )
})
