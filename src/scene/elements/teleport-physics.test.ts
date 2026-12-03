/**
 * Телепорт на настоящем Rapier в node (F-33): мир трассы собирается так же, как в Level.tsx,
 * телепорт работает тем же кодом, что teleport.element.tsx (core/teleport.ts: tracker до шага,
 * teleportStep после). Проверяем: мяч входит в портал на разных скоростях и углах, выходит в
 * сторону выхода с тем же модулем скорости, не проваливается на выходе и не попадает в петлю.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { isWallMaterial } from '../../core/surface'
import { Euler, Quaternion } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { rollingResistanceFactor } from '../../core/ball-motion'
import type { ColliderDef } from '../../core/colliders'
import { buildCourse, degToRad, FLOOR_TOP, rotateY, type Course } from '../../core/course'
import type { Teleport } from '../../core/elements/teleport'
import { LevelSchema, type Level } from '../../core/level-schema'
import { levelFiles } from '../../core/levels'
import type { Vec3 } from '../../core/math'
import { DEFAULT_PHYSICS_CONFIG as C } from '../../core/physics-config'
import {
  createTeleportTracker,
  portalFrame,
  releaseIgnored,
  teleportStep,
  type TeleportJump,
} from '../../core/teleport'
import { createBallCcd } from '../ball-ccd'
import { TILE_CATALOG } from '../tiles/catalog'

const DT = 1 / 60
const R = C.ball.radius
const Y = FLOOR_TOP + R

beforeAll(async () => {
  await RAPIER.init()
})

function surface(d: RAPIER.ColliderDesc, wall: boolean) {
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
  world.createCollider(surface(d, isWallMaterial(def.material)), body)
}

const v3 = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z]

/** Мир уровня без препятствий и воды (их проверяют свои тесты) и шаг игры с телепортами. */
function makeWorld(level: Level) {
  const course: Course = buildCourse(level, TILE_CATALOG, R)
  const world = new RAPIER.World({ x: 0, y: -C.world.gravity, z: 0 })
  world.timestep = DT
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const mesh = RAPIER.ColliderDesc.trimesh(
    new Float32Array(course.floorMesh.vertices),
    new Uint32Array(course.floorMesh.indices),
    RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
  )
  world.createCollider(surface(mesh, false), fixed)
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
  const teleports = level.elements.filter((e): e is Teleport => e.kind === 'teleport')
  const entries = teleports.map((t) => portalFrame(t.in).center)
  const tracker = createTeleportTracker()
  const jumps: (TeleportJump & { before: Vec3 })[] = []

  /** Шаг как в игре (фаза rolling): сопротивление качению, CCD, физика, телепорты. */
  const step = () => {
    const v = ball.linvel()
    const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
    ball.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
    const p = v3(ball.translation())
    releaseIgnored(tracker, p)
    tracker.prev = p
    ccd.update(world, ball, DT)
    world.step()
    for (const t of teleports) {
      const before = v3(ball.linvel())
      const state = { position: v3(ball.translation()), linvel: before, angvel: v3(ball.angvel()) }
      const jump = teleportStep(tracker, t, state, R, entries)
      if (!jump) continue
      ball.setTranslation({ x: jump.position[0], y: jump.position[1], z: jump.position[2] }, true)
      ball.setLinvel({ x: jump.linvel[0], y: jump.linvel[1], z: jump.linvel[2] }, true)
      ball.setAngvel({ x: jump.angvel[0], y: jump.angvel[1], z: jump.angvel[2] }, true)
      jumps.push({ ...jump, before })
    }
  }
  /** Поставить мяч и дать ему лечь на пол. */
  const place = (p: Vec3) => {
    ball.setTranslation({ x: p[0], y: p[1], z: p[2] }, true)
    ball.setLinvel({ x: 0, y: 0, z: 0 }, true)
    ball.setAngvel({ x: 0, y: 0, z: 0 }, true)
    for (let i = 0; i < 10; i++) world.step()
  }
  return { ball, step, place, jumps }
}

function loadLevel(id: string): Level {
  const file = levelFiles.find(([path]) => path.includes(id))
  if (!file) throw new Error(`нет уровня ${id}`)
  return LevelSchema.parse(file[1])
}

const len = (v: Vec3) => Math.hypot(...v)

describe('телепорт уровня 05-teleport', () => {
  const level = loadLevel('05-teleport')
  const tp = level.elements.find((e): e is Teleport => e.kind === 'teleport')!
  const entry = portalFrame(tp.in)
  const exit = portalFrame(tp.out)

  const cases = [1, 3, 8, 15, 25].flatMap((speed) =>
    [-25, -10, 0, 10, 25].map((deg) => [speed, deg] as const),
  )

  it.each(cases)(
    '%d м/с под углом %d°: выходит из выхода в его сторону с тем же модулем',
    (speed, deg) => {
      const { ball, step, place, jumps } = makeWorld(level)
      // Мяч в полуметре перед входом, направлен в центр портала под углом к его оси.
      const dir = rotateY(entry.forward, degToRad(deg))
      place([entry.center[0] - dir[0] * 0.5, Y, entry.center[2] - dir[2] * 0.5])
      ball.setLinvel({ x: dir[0] * speed, y: 0, z: dir[2] * speed }, true)

      for (let i = 0; i < 120 && jumps.length === 0; i++) step()
      expect(jumps, 'мяч не вошёл в портал').toHaveLength(1)
      const jump = jumps[0]!
      expect(len(jump.linvel)).toBeCloseTo(len(jump.before), 6)
      // Направление относительно оси выхода — то же, что было относительно оси входа.
      const along = jump.linvel[0] * exit.forward[0] + jump.linvel[2] * exit.forward[2]
      const horiz = Math.hypot(jump.linvel[0], jump.linvel[2])
      const before = jump.before
      const alongIn = before[0] * entry.forward[0] + before[2] * entry.forward[2]
      expect(along / horiz).toBeCloseTo(alongIn / Math.hypot(before[0], before[2]), 6)
      expect(along).toBeGreaterThan(0)

      // После выхода: мяч на полу, катится от выхода, не проваливается и не прыгает обратно.
      const start = v3(ball.translation())
      expect(start[0]).toBeCloseTo(exit.center[0])
      expect(start[2]).toBeCloseTo(exit.center[2])
      for (let i = 0; i < 30; i++) {
        step()
        const p = v3(ball.translation())
        const onExitTile =
          Math.abs(p[0] - exit.center[0]) < 0.5 && Math.abs(p[2] - exit.center[2]) < 0.5
        if (!onExitTile) break
        expect(p[1], `мяч ниже пола на шаге ${i}`).toBeGreaterThan(Y - 0.01)
        expect(p[1], `мяч подскочил на шаге ${i}`).toBeLessThan(Y + 0.01)
      }
      expect(jumps).toHaveLength(1)
      const moved = v3(ball.translation())
      const progress =
        (moved[0] - start[0]) * exit.forward[0] + (moved[2] - start[2]) * exit.forward[2]
      expect(progress, 'мяч не уехал от выхода').toBeGreaterThan(0)
    },
  )
})

describe('защита от петли', () => {
  /**
   * Два острова, телепорты навстречу: выход «a» — это вход «b», выход «b» — вход «a».
   * Без защиты мяч прыгал бы между ними каждый шаг.
   */
  const level = LevelSchema.parse({
    version: 1,
    id: 'loop',
    name: 'loop',
    par: 2,
    start: { cell: [0, 1] },
    tiles: [
      { type: 'hole-square', cell: [0, 0], rot: 180 },
      { type: 'straight', cell: [0, 1] },
      { type: 'straight', cell: [0, 2] },
      { type: 'end', cell: [0, 3] },
      { type: 'end', cell: [3, 0], rot: 180 },
      { type: 'straight', cell: [3, 1] },
      { type: 'straight', cell: [3, 2] },
      { type: 'end', cell: [3, 3] },
    ],
    elements: [
      { kind: 'teleport', id: 'a', in: { cell: [0, 2], rot: 0 }, out: { cell: [3, 1], rot: 0 } },
      { kind: 'teleport', id: 'b', in: { cell: [3, 1], rot: 180 }, out: { cell: [0, 2], rot: 0 } },
    ],
  })

  it.each([0.3, 1, 4, 12])('%d м/с: один скачок, мяч выкатывается из выхода-входа', (speed) => {
    const { ball, step, place, jumps } = makeWorld(level)
    // Мяч у самой границы входа «a»: даже медленный в него вкатится.
    place([0, Y, 1.75])
    ball.setLinvel({ x: 0, y: 0, z: speed }, true)
    for (let i = 0; i < 60 && jumps.length === 0; i++) step()
    expect(jumps).toHaveLength(1)
    for (let i = 0; i < 240; i++) step()
    const p = v3(ball.translation())
    // Остался на острове выхода: не вернулся порталом «b».
    expect(p[0]).toBeCloseTo(3, 1)
    expect(p[1]).toBeGreaterThan(Y - 0.01)
    // Быстрый мяч отскочил от торца и вернулся в «b» уже честно, после выхода из зоны.
    if (jumps.length > 1) {
      expect(jumps.length).toBeLessThan(4)
    }
  })

  it('мяч, вернувшийся во вход «b» после выхода из зоны, телепортируется снова', () => {
    const { ball, step, place, jumps } = makeWorld(level)
    place([0, Y, 1])
    ball.setLinvel({ x: 0, y: 0, z: 2 }, true)
    for (let i = 0; i < 60 && jumps.length === 0; i++) step()
    expect(jumps).toHaveLength(1)
    // Выкатываем мяч из зоны вперёд и отправляем назад во вход «b».
    for (let i = 0; i < 40; i++) step()
    expect(ball.translation().z).toBeGreaterThan(1.3)
    ball.setLinvel({ x: 0, y: 0, z: -3 }, true)
    for (let i = 0; i < 60 && jumps.length === 1; i++) step()
    expect(jumps).toHaveLength(2)
    expect(jumps[1]!.to[0]).toBeCloseTo(0)
  })
})
