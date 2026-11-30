/**
 * Пол трассы на настоящем Rapier в node (N-21): мяч не подпрыгивает на стыках тайлов.
 * Мир собирается так же, как в Level.tsx: сетка пола с FIX_INTERNAL_EDGES, боксы-страховка
 * под ней, бортики и лунки. Препятствия не нужны: проверяется только пол.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { Euler, Quaternion } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { rollingResistanceFactor } from '../core/ball-motion'
import type { ColliderDef } from '../core/colliders'
import { buildCourse, FLOOR_TOP, rotateY, type Course } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import type { Vec3 } from '../core/math'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { TILE_CATALOG } from './tiles/catalog'

const DT = 1 / 60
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
  world.createCollider(withSurface(d, def.material === 'wall'), body)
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
  world.createCollider(withSurface(mesh, false), fixed)
  for (const f of course.floors) addBox(world, fixed, f, [0, 0, 0], 0)
  for (const h of course.holes) for (const c of h.colliders) addBox(world, fixed, c, [0, 0, 0], 0)
  for (const t of course.tiles)
    for (const c of t.colliders) addBox(world, fixed, c, t.position, t.yaw)
  const ball = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(...course.start)
      .setCcdEnabled(true)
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
  return { world, ball }
}

/**
 * Катим мяч от старта по первой прямой (+z — так начинаются все уровни) и меряем подъём
 * над полом, пока мяч едет вперёд и не дошёл до лунки или бортика.
 */
function maxLift(course: Course, speed: number) {
  const { world, ball } = makeWorld(course)
  for (let i = 0; i < 20; i++) world.step()
  ball.setLinvel({ x: 0, y: 0, z: speed }, true)
  const hole = course.holes[0]!.position
  let lift = 0
  let where = ''
  for (let i = 0; i < 600; i++) {
    const v = ball.linvel()
    const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
    ball.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true)
    world.step()
    const p = ball.translation()
    const u = ball.linvel()
    // Дальше — проём лунки или отскок от бортика: там вертикальное движение законно.
    const nearHole = Math.hypot(p.x - hole[0], p.z - hole[2]) < 0.25
    if (u.z <= 0.05 || Math.abs(u.x) > 0.05 || nearHole) break
    const l = p.y - (FLOOR_TOP + R)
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
