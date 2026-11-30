/**
 * Проверки ощущения удара на настоящем Rapier в node, с тем же конфигом и логикой, что в Ball.tsx:
 * N-22 (слабый удар стоит за ≤ 2 с, любой — за ≤ 10 с) и N-20 (сильный удар не пробивает стенку).
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { rollingResistanceFactor, StopDetector } from '../core/ball-motion'
import { DEFAULT_PHYSICS_CONFIG as C, shotPower } from '../core/physics-config'

const DT = 1 / 60

beforeAll(async () => {
  await RAPIER.init()
})

function makeWorld(withWall: boolean) {
  const world = new RAPIER.World({ x: 0, y: -C.world.gravity, z: 0 })
  world.timestep = DT
  const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(50, 0.1, 50)
      .setTranslation(0, -0.1, 0)
      .setFriction(C.surface.greenFriction)
      .setRestitution(C.surface.greenRestitution),
    floor,
  )
  if (withWall) {
    // Тонкая стенка 5 см поперёк пути мяча в 1 м от старта.
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(5, 0.1, 0.025)
        .setTranslation(0, 0.1, -1)
        .setFriction(C.surface.wallFriction)
        .setRestitution(C.surface.wallRestitution),
      floor,
    )
  }
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, C.ball.radius, 0)
      .setLinearDamping(C.ball.linearDamping)
      .setAngularDamping(C.ball.angularDamping)
      .setCcdEnabled(true)
      .setCanSleep(false),
  )
  world.createCollider(
    RAPIER.ColliderDesc.ball(C.ball.radius)
      .setDensity(C.ball.density)
      .setFriction(C.ball.friction)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max),
    body,
  )
  return { world, body }
}

/** Бьёт по мячу в сторону -Z с силой power и шагает до остановки. */
function simulate(power: number, withWall = false) {
  const { world, body } = makeWorld(withWall)
  // Мяч успевает лечь на пол.
  for (let i = 0; i < 30; i++) world.step()
  const speed = power * C.shot.maxSpeed
  body.applyImpulse({ x: 0, y: 0, z: -speed * body.mass() }, true)
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  const detector = new StopDetector()
  let minZ = 0
  for (let step = 1; step <= 60 * 30; step++) {
    const v = body.linvel()
    ray.origin = body.translation()
    if (world.castRay(ray, C.ball.radius + 0.02, true, undefined, undefined, undefined, body)) {
      const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
      body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
      const w = body.angvel()
      body.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true)
    }
    world.step()
    minZ = Math.min(minZ, body.translation().z)
    if (detector.step(body.linvel(), C.stop.speedThreshold, C.stop.steps)) {
      return { seconds: step * DT, distance: -body.translation().z, minZ, y: body.translation().y }
    }
  }
  return { seconds: Infinity, distance: -body.translation().z, minZ, y: body.translation().y }
}

describe('ощущение удара', () => {
  const minPower = shotPower(C.shot.minDrag, C.shot)

  it('удар минимальной силы останавливается за ≤ 2 с (N-22)', () => {
    expect(simulate(minPower).seconds).toBeLessThanOrEqual(2)
  })

  it.each([0.25, 0.5, 1])('удар силой %s останавливается за ≤ 10 с (N-22)', (power) => {
    expect(simulate(power).seconds).toBeLessThanOrEqual(10)
  })

  it('максимальный удар не пробивает тонкую стенку (N-20)', () => {
    const r = simulate(1, true)
    // Стенка на z = -1 толщиной 5 см: центр мяча не должен оказаться за ней.
    expect(r.minZ).toBeGreaterThan(-1 + 0.025)
    expect(r.y).toBeGreaterThan(0)
  })
})
