/**
 * Пол и бортики трассы на настоящем Rapier в node: мяч не подпрыгивает на стыках тайлов (N-21),
 * катится без рывков, отскакивает от бортиков с их упругостью и не пролетает сквозь бортики
 * на максимальной силе удара (N-20).
 * Мир собирается так же, как в Level.tsx: сетка пола с FIX_INTERNAL_EDGES, боксы-страховка
 * под ровным полом, бортики и лунки. Препятствия не нужны: проверяется только пол.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { Euler, Quaternion } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { followRisingFloor, rollingResistanceFactor } from '../core/ball-motion'
import { capCeiling, pullUnderCeiling } from '../core/ceiling'
import type { ColliderDef } from '../core/colliders'
import {
  buildCourse,
  degToRad,
  floorHeightAt,
  FLOOR_TOP,
  rotateY,
  tileDefOf,
  type Course,
} from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import type { Vec3 } from '../core/math'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { createBallCcd } from './ball-ccd'
import { addTrackMeshes } from './test-world'
import { collisionGroupsFor, FLOOR_COLLISION_GROUPS } from './collision-groups'
import { TILE_CATALOG } from './tiles/catalog'

const DT = 1 / 60
/** Потолок — поверхность газона; трение с мячом по правилу Min, отскок по Max (как у боксов). */
const CEILING = {
  restitution: C.surface.greenRestitution,
  friction: Math.min(C.surface.greenFriction, C.ball.friction),
}
const R = C.ball.radius
/** Допустимый подъём мяча над полом при качении, м. */
const MAX_LIFT = 0.003

beforeAll(async () => {
  await RAPIER.init()
})

function withSurface(d: RAPIER.ColliderDesc, wall: boolean) {
  return d
    .setFriction(wall ? C.surface.wallFriction : C.surface.greenFriction)
    .setRestitution(wall ? C.surface.wallRestitution : C.surface.greenRestitution)
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average)
}

function addBox(
  world: RAPIER.World,
  body: RAPIER.RigidBody,
  def: ColliderDef,
  at: Vec3,
  yaw: number,
) {
  if (def.shape !== 'box') return
  const q = new Quaternion()
    .setFromEuler(new Euler(0, yaw, 0))
    .multiply(new Quaternion().setFromEuler(new Euler(...(def.rotation ?? [0, 0, 0]), 'XYZ')))
  const [x, y, z] = rotateY(def.position, yaw)
  const d = RAPIER.ColliderDesc.cuboid(def.size[0] / 2, def.size[1] / 2, def.size[2] / 2)
    .setTranslation(at[0] + x, at[1] + y, at[2] + z)
    .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
  const wall = def.material === 'wall'
  world.createCollider(
    withSurface(d, wall).setCollisionGroups(collisionGroupsFor(def.material)),
    body,
  )
}

function makeWorld(course: Course) {
  const world = new RAPIER.World({ x: 0, y: -C.world.gravity, z: 0 })
  world.timestep = DT
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const mesh = RAPIER.ColliderDesc.trimesh(
    new Float32Array(course.floorMesh.vertices),
    new Uint32Array(course.floorMesh.indices),
    RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
  )
  world.createCollider(withSurface(mesh, false).setCollisionGroups(FLOOR_COLLISION_GROUPS), fixed)
  addTrackMeshes(world, fixed, course)
  for (const f of course.floors) addBox(world, fixed, f, [0, 0, 0], 0)
  for (const h of course.holes) for (const c of h.colliders) addBox(world, fixed, c, [0, 0, 0], 0)
  for (const t of course.tiles)
    for (const c of t.colliders) addBox(world, fixed, c, t.position, t.yaw)
  const ball = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(...course.start)
      .setLinearDamping(C.ball.linearDamping)
      .setAngularDamping(C.ball.angularDamping)
      .setCanSleep(false),
  )
  world.createCollider(
    RAPIER.ColliderDesc.ball(R)
      .setDensity(C.ball.density)
      .setFriction(C.ball.friction)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max),
    ball,
  )
  const ccd = createBallCcd(RAPIER, R)
  /**
   * Шаг как в игре: быстрый мяч ведём вдоль поднимающегося пола (followRisingFloor),
   * CCD включается, только когда впереди бортик (ball-ccd.ts), потолки — формулой (core/ceiling.ts).
   */
  const step = () => {
    const up = followRisingFloor(ball.translation(), ball.linvel(), R, DT, (x, z) =>
      floorHeightAt(course, x, z),
    )
    if (up) ball.setLinvel(up, true)
    // Как Ball.tsx: невидимые потолки (core/ceiling.ts).
    const capped = capCeiling(course.ceilings, ball.translation(), ball.linvel(), R, DT, CEILING)
    if (capped) ball.setLinvel(capped, true)
    ccd.update(world, ball, DT)
    const bp = ball.translation()
    const before = { x: bp.x, y: bp.y, z: bp.z }
    world.step()
    const pulled = pullUnderCeiling(
      course.ceilings,
      before,
      ball.translation(),
      ball.linvel(),
      R,
      CEILING,
    )
    if (pulled) {
      ball.setTranslation(pulled.position, true)
      ball.setLinvel(pulled.velocity, true)
    }
  }
  return { world, ball, step }
}

/**
 * Катим мяч от старта по первой прямой (+z — так начинаются все уровни) и меряем подъём
 * над полом, пока мяч едет вперёд и не дошёл до лунки или бортика.
 */
function maxLift(course: Course, speed: number) {
  const { ball, step } = makeWorld(course)
  for (let i = 0; i < 20; i++) step()
  ball.setLinvel({ x: 0, y: 0, z: speed }, true)
  const hole = course.holes[0]!.position
  let lift = 0
  let where = ''
  for (let i = 0; i < 600; i++) {
    const v = ball.linvel()
    const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
    ball.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
    step()
    const p = ball.translation()
    const u = ball.linvel()
    // Дальше — проём лунки или отскок от бортика: там вертикальное движение законно.
    const nearHole = Math.hypot(p.x - hole[0], p.z - hole[2]) < 0.25
    // Горки, рельеф, обрывы и сплайн-детали проверяются отдельно: на них замер заканчивается.
    const cell = [Math.round(p.x), Math.round(p.z)]
    const onSlope = course.tiles.some(
      (t) =>
        (t.slope || t.dome || t.track || t.opening) &&
        t.covers.some(([cx, cz]) => cx === cell[0] && cz === cell[1]),
    )
    if (u.z <= 0.05 || Math.abs(u.x) > 0.05 || nearHole || onSlope) break
    // От пола под мячом: тайлы могут стоять на этаже.
    const l = p.y - ((floorHeightAt(course, p.x, p.z, p.y) ?? FLOOR_TOP) + R)
    if (l > lift) {
      lift = l
      where = `x=${p.x.toFixed(2)} z=${p.z.toFixed(2)}`
    }
  }
  return { lift, where }
}

describe('пол трассы (N-21)', () => {
  const levels = levelFiles.map(([, data]) => LevelSchema.parse(data))

  it.each(levels.flatMap((l) => [2, 5, 9, 15].map((v) => [l.id, v, l] as const)))(
    '%s, %d м/с: мяч не подпрыгивает на стыках',
    (_id, speed, level) => {
      const course = buildCourse(level, TILE_CATALOG, R)
      const { lift, where } = maxLift(course, speed)
      expect(lift, `подъём ${(lift * 1000).toFixed(1)} мм у ${where}`).toBeLessThan(MAX_LIFT)
    },
  )
})

/** Путь мяча за каждый шаг при качении по первой прямой. */
function stepLengths(course: Course, speed: number, steps = 25) {
  const { ball, step } = makeWorld(course)
  for (let i = 0; i < 20; i++) step()
  ball.setLinvel({ x: 0, y: 0, z: speed }, true)
  const out: number[] = []
  let prev = ball.translation().z
  for (let i = 0; i < steps; i++) {
    const v = ball.linvel()
    const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
    ball.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
    step()
    const z = ball.translation().z
    out.push(z - prev)
    prev = z
  }
  return out
}

describe('плавность качения', () => {
  const level = LevelSchema.parse(levelFiles[0]![1])
  const course = buildCourse(level, TILE_CATALOG, R)

  it.each([1.5, 4, 8])('%d м/с: шаги мяча меняются плавно, без рывков', (speed) => {
    const d = stepLengths(course, speed)
    for (let i = 1; i < d.length - 1; i++) {
      const expected = (d[i - 1]! + d[i + 1]!) / 2
      // Скорость падает плавно: шаг отличается от среднего соседей меньше чем на 3%.
      expect(Math.abs(d[i]! - expected) / expected, `шаг ${i}: ${d.join(' ')}`).toBeLessThan(0.03)
    }
  })
})

const isWall = (c: ColliderDef) => c.material === 'wall'

describe('бортики держат удар максимальной силы (N-20)', () => {
  const levels = levelFiles
    .map(([, data]) => LevelSchema.parse(data))
    // На уровнях с водой мяч законно улетает с трассы без бортиков, на уровнях с трамплинами —
    // падает в обрыв между островами (проверяется в jump-physics.test.ts), с тайлов без бортиков
    // (`open`, `hole-open`, приподнятые без бортиков) — падает с края.
    .filter((l) => !l.elements.some((e) => e.kind === 'water'))
    // Рельеф на максимальной силе работает как трамплин: валы (склон ~34°), горб и яма (~12°).
    .filter(
      (l) =>
        !l.tiles.some((t) =>
          [
            'jump',
            'hill-round',
            'hill-square',
            'bump',
            'bump-walls',
            'bump-down-walls',
            'gap',
          ].includes(t.type),
        ),
    )
    .filter((l) => l.tiles.every((t) => tileDefOf(TILE_CATALOG, t.type)!.colliders.some(isWall)))

  /** Центр мяча над полом, при котором он перелетает бортик (верх бортика 0,24 над полом), м. */
  const OVER_WALL = 0.2

  it.each(levels.map((l) => [l.id, l] as const))(
    '%s: мяч не вылетает сквозь бортики ни в одном направлении',
    (_id, level) => {
      const course = buildCourse(level, TILE_CATALOG, R)
      const { min, max } = course.bounds
      const lost: number[] = []
      for (let deg = 0; deg < 360; deg += 15) {
        const { ball, step } = makeWorld(course)
        for (let i = 0; i < 10; i++) step()
        const a = degToRad(deg)
        const v = C.shot.maxSpeed
        ball.setLinvel({ x: Math.sin(a) * v, y: 0, z: Math.cos(a) * v }, true)
        // Высота мяча над полом, когда он покинул клетки трассы: выше бортика — честный вылет
        // (невидимых продолжений бортиков нет), ниже — пролетел сквозь бортик.
        let exitLift: number | null = null
        let last: { y: number; floor: number } | null = null
        for (let i = 0; i < 240; i++) {
          step()
          const q = ball.translation()
          const floor = floorHeightAt(course, q.x, q.z, q.y)
          if (floor !== null) last = { y: q.y, floor }
          else if (exitLift === null && last) exitLift = last.y - last.floor
        }
        const p = ball.translation()
        // В стакане лунки центр мяча ниже нуля — это попадание, а не вылет.
        const out = p.y < -0.3 || p.x < min[0] || p.x > max[0] || p.z < min[2] || p.z > max[2]
        const overWall = exitLift !== null && exitLift > OVER_WALL
        if (out && !overWall) lost.push(deg)
      }
      expect(lost, `мяч вылетел при ударе под углами ${lost.join(', ')}°`).toEqual([])
    },
    30_000,
  )
})

describe('отскок от бортика', () => {
  // Уровень 1: старт в тупике, задняя стенка в 0,35 м от мяча, перпендикулярно удару.
  const level = LevelSchema.parse(levelFiles[0]![1])
  const course = buildCourse(level, TILE_CATALOG, R)

  it.each([3, 6, 12, 25])('%d м/с: мяч отскакивает с упругостью бортика', (speed) => {
    const { ball, step } = makeWorld(course)
    for (let i = 0; i < 10; i++) step()
    ball.setLinvel({ x: 0, y: 0, z: -speed }, true)
    let before = 0
    let after = 0
    for (let i = 0; i < 120 && after === 0; i++) {
      const vz = ball.linvel().z
      step()
      const nz = ball.linvel().z
      if (vz < -0.1 && nz > 0) {
        before = -vz
        after = nz
      }
    }
    expect(before, 'мяч не дошёл до бортика').toBeGreaterThan(0)
    expect(after / before).toBeCloseTo(C.surface.wallRestitution, 1)
  })
})
