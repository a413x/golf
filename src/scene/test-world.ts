/**
 * Мир трассы на настоящем Rapier для тестов в node: собирается так же, как в Level.tsx
 * (сетка пола с FIX_INTERNAL_EDGES, боксы-страховка, бортики и лунки), мяч — как в Ball.tsx
 * (адаптивная CCD, сопротивление качению, пока мяч касается пола). Перед вызовом — RAPIER.init().
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { Euler, Quaternion } from 'three'
import { followRisingFloor, rollingResistanceFactor } from '../core/ball-motion'
import type { ColliderDef } from '../core/colliders'
import { floorHeightAt, rotateY, type Course } from '../core/course'
import type { Vec3 } from '../core/math'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { createWallHopGuard } from './wall-hop'
import { createBallCcd } from './ball-ccd'
import { constrainBarrel } from '../core/barrel'
import { capCeiling, pullUnderCeiling } from '../core/ceiling'
import { createLoopRider } from './loop-rider'
import { collisionGroupsFor, FLOOR_COLLISION_GROUPS } from './collision-groups'

export const DT = 1 / 60
/** Потолок — поверхность газона; трение с мячом по правилу Min, отскок по Max (как у боксов). */
const CEILING = {
  restitution: C.surface.greenRestitution,
  friction: Math.min(C.surface.greenFriction, C.ball.friction),
}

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

/** Сплайн-детали: сетки пола и бортиков из геометрии моделей, как TrackColliders в Level.tsx. */
export function addTrackMeshes(world: RAPIER.World, body: RAPIER.RigidBody, course: Course) {
  const add = (flat: readonly number[], wall: boolean) => {
    if (flat.length === 0) return
    const d = RAPIER.ColliderDesc.trimesh(
      new Float32Array(flat),
      Uint32Array.from({ length: flat.length / 3 }, (_, i) => i),
      RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
    )
    world.createCollider(
      withSurface(d, wall).setCollisionGroups(
        wall ? collisionGroupsFor('wall') : FLOOR_COLLISION_GROUPS,
      ),
      body,
    )
  }
  add(course.trackFloor, false)
  add(course.trackWalls, true)
}

export interface TestWorld {
  world: RAPIER.World
  ball: RAPIER.RigidBody
  /** Шаг как в игре: подъём быстрого мяча по горке, CCD по ball-ccd.ts, сопротивление качению по Ball.tsx, затем world.step(). */
  step(): void
}

/** beforeStep вызывается перед каждым шагом, как useBeforePhysicsStep элементов. */
/**
 * hooksLast: beforeStep после логики мяча (петля, CCD) — в игре порядок обработчиков шага
 * (бустеры и мяч) не гарантирован, тесты проверяют оба.
 */
export function makeCourseWorld(
  course: Course,
  beforeStep?: (w: TestWorld) => void,
  { hooksLast = false } = {},
): TestWorld {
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
  const R = C.ball.radius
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
  const hop = createWallHopGuard(RAPIER, R)
  const rider = createLoopRider(
    course.loops,
    R,
    () => C.world.gravity,
    () => C.ball.rollingDecel,
  )
  const down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  const tw: TestWorld = {
    world,
    ball,
    step() {
      if (!hooksLast) beforeStep?.(tw)
      // Как Ball.tsx: в петле мяч ведётся по её окружности, остальное в этом шаге не нужно.
      if (rider.step(ball, DT)) {
        ccd.update(world, ball, DT)
        if (hooksLast) beforeStep?.(tw)
        world.step()
        return
      }
      // Как Ball.tsx: столкновения с полом и бортиками бочек.
      const fix = constrainBarrel(course.barrels, ball.translation(), ball.linvel(), R)
      if (fix) {
        ball.setTranslation(fix.position, true)
        ball.setLinvel(fix.velocity, true)
      }
      // Как Ball.tsx: быстрый мяч ведём вдоль поднимающегося пола.
      const up = followRisingFloor(ball.translation(), ball.linvel(), R, DT, (x, z, y) =>
        floorHeightAt(course, x, z, y),
      )
      if (up) ball.setLinvel(up, true)
      // Как Ball.tsx: потолок держит мяч, поднимающийся под ним снизу.
      const capped = capCeiling(course.ceilings, ball.translation(), ball.linvel(), R, DT, CEILING)
      if (capped) ball.setLinvel(capped, true)
      ccd.update(world, ball, DT)
      down.origin = ball.translation()
      if (world.castRay(down, R + 0.02, true, undefined, undefined, undefined, ball)) {
        const v = ball.linvel()
        const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
        if (k !== 1) {
          ball.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
          const w = ball.angvel()
          ball.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true)
        }
      }
      if (hooksLast) beforeStep?.(tw)
      hop.before(world, ball)
      const bp = ball.translation()
      const before = { x: bp.x, y: bp.y, z: bp.z }
      world.step()
      hop.after(ball)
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
    },
  }
  return tw
}
