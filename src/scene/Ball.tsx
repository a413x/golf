import {
  BallCollider,
  RigidBody,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
  useRapier,
  type CollisionEnterPayload,
} from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import { FrontSide } from 'three'
import {
  followRisingFloor,
  rollingResistanceFactor,
  StopDetector,
  type XYZ,
} from '../core/ball-motion'
import type { Vec3 } from '../core/math'
import { getPhysicsConfig } from '../core/physics-config'
import { events } from '../events'
import { gameStore } from '../stores/game'
import type { BallHandle } from './ball-handle'
import { createBallCcd } from './ball-ccd'
import { createWallHopGuard } from './wall-hop'
import { createLoopRider } from './loop-rider'
import { constrainBarrel, type PlacedBarrel } from '../core/barrel'
import { capCeiling, pullUnderCeiling, type PlacedCeiling } from '../core/ceiling'
import type { PlacedLoop } from '../core/loop'
import { usePhysicsConfig } from './usePhysicsConfig'

interface BallProps {
  handle: BallHandle
  start: Vec3
  /** Ниже этой высоты мяч считается вылетевшим за трассу (F-30). */
  killY: number
  /** Высота пола трассы в точке (null — пола нет): по ней быстрый мяч заезжает на горку. */
  floorAt: (x: number, z: number, y: number) => number | null
  /** Петли трассы: в них мяч ведётся по окружности (core/loop.ts). */
  loops: readonly PlacedLoop[]
  /** Бочки трассы: пол и бортики формулой (core/barrel.ts). */
  barrels: readonly PlacedBarrel[]
  /** Невидимые потолки над тайлами (core/ceiling.ts). */
  ceilings: readonly PlacedCeiling[]
  /** Мяч остановился после удара. steps — сколько шагов физики он катился. */
  onStopped: (position: Vec3, steps: number) => void
  /** Мяч упал ниже killY. */
  onOut: () => void
}

const ZERO = { x: 0, y: 0, z: 0 }

/** Потолок — поверхность газона: трение с мячом по правилу Min, отскок по Max (как у коллайдеров). */
function ceilingSurface(ball: { friction: number }) {
  const { surface } = getPhysicsConfig()
  return {
    restitution: surface.greenRestitution,
    friction: Math.min(surface.greenFriction, ball.friction),
  }
}

export function Ball({
  handle,
  start,
  killY,
  floorAt,
  loops,
  barrels,
  ceilings,
  onStopped,
  onOut,
}: BallProps) {
  const config = usePhysicsConfig()
  const { rapier, world } = useRapier()
  const detector = useMemo(() => new StopDetector(), [])
  /** Скорость до шага: в onCollisionEnter скорость уже после отскока. */
  const prevVel = useRef<XYZ>({ x: 0, y: 0, z: 0 })
  const rollingSteps = useRef(0)
  const downRay = useMemo(
    () => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }),
    [rapier],
  )

  const ccd = useMemo(() => createBallCcd(rapier, config.ball.radius), [rapier, config.ball.radius])
  const hop = useMemo(
    () => createWallHopGuard(rapier, config.ball.radius),
    [rapier, config.ball.radius],
  )
  /** Мяч на этом шаге катится по трассе (не в петле): после шага гасим подлёт от бортика. */
  const hopArmed = useRef(false)
  /** Положение мяча перед шагом физики: для поправки под потолок после шага. */
  const beforeStepPos = useRef<XYZ>({ x: 0, y: 0, z: 0 })
  const rider = useMemo(
    () =>
      createLoopRider(
        loops,
        config.ball.radius,
        () => getPhysicsConfig().world.gravity,
        () => getPhysicsConfig().ball.rollingDecel,
      ),
    [loops, config.ball.radius],
  )

  useBeforePhysicsStep(() => {
    const body = handle.body.current
    hopArmed.current = false
    if (!body) return
    const cfg = getPhysicsConfig().ball
    // Петля ведёт мяч только в полёте после удара; возврат мяча или новая лунка — сброс.
    if (gameStore.getState().phase !== 'rolling') rider.reset()
    else if (rider.step(body, world.timestep)) {
      ccd.update(world, body, world.timestep)
      const lv = body.linvel()
      prevVel.current = { x: lv.x, y: lv.y, z: lv.z }
      return
    }
    // Бочка: столкновения с её полом и бортиками (формулой) до шага физики.
    const fix = constrainBarrel(barrels, body.translation(), body.linvel(), cfg.radius)
    if (fix) {
      body.setTranslation(fix.position, true)
      body.setLinvel(fix.velocity, true)
    }
    const up = followRisingFloor(
      body.translation(),
      body.linvel(),
      cfg.radius,
      world.timestep,
      floorAt,
    )
    if (up) body.setLinvel(up, true)
    // Потолок держит мяч, поднимающийся под ним снизу.
    const capped = capCeiling(
      ceilings,
      body.translation(),
      body.linvel(),
      cfg.radius,
      world.timestep,
      ceilingSurface(cfg),
    )
    if (capped) body.setLinvel(capped, true)
    const bp = body.translation()
    beforeStepPos.current = { x: bp.x, y: bp.y, z: bp.z }
    ccd.update(world, body, world.timestep)
    const v = body.linvel()
    prevVel.current = { x: v.x, y: v.y, z: v.z }
    hop.before(world, body)
    hopArmed.current = true

    // Сопротивление качению — только когда мяч касается пола.
    const p = body.translation()
    downRay.origin = p
    const hit = world.castRay(
      downRay,
      cfg.radius + 0.02,
      true,
      undefined,
      undefined,
      undefined,
      body,
    )
    if (!hit) return
    const k = rollingResistanceFactor(v, cfg.rollingDecel, world.timestep)
    if (k === 1) return
    body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
    const w = body.angvel()
    body.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true)
  })

  useAfterPhysicsStep(() => {
    const body = handle.body.current
    if (!body) return
    if (hopArmed.current) {
      hop.after(body)
      const pulled = pullUnderCeiling(
        ceilings,
        beforeStepPos.current,
        body.translation(),
        body.linvel(),
        getPhysicsConfig().ball.radius,
        ceilingSurface(getPhysicsConfig().ball),
      )
      if (pulled) {
        body.setTranslation(pulled.position, true)
        body.setLinvel(pulled.velocity, true)
      }
    }
    const p = body.translation()

    // Мяч катится только в фазе rolling: остановку и аут проверяем лишь в ней.
    if (gameStore.getState().phase !== 'rolling') {
      detector.reset()
      rollingSteps.current = 0
      return
    }

    if (p.y < killY) {
      body.setLinvel(ZERO, true)
      body.setAngvel(ZERO, true)
      detector.reset()
      onOut()
      return
    }

    rollingSteps.current++
    const { speedThreshold, steps } = getPhysicsConfig().stop
    if (detector.step(body.linvel(), speedThreshold, steps)) {
      body.setLinvel(ZERO, true)
      body.setAngvel(ZERO, true)
      detector.reset()
      onStopped([p.x, p.y, p.z], rollingSteps.current)
    }
  })

  const onCollisionEnter = ({ manifold, other }: CollisionEnterPayload) => {
    if (other.collider.isSensor()) return
    const n = manifold.normal()
    // Пол не считается: звук и тряска нужны только от стенок и препятствий.
    if (Math.abs(n.y) > 0.7) return
    const v = prevVel.current
    const speed = Math.abs(v.x * n.x + v.y * n.y + v.z * n.z)
    if (speed < 0.05) return
    const kind = other.rigidBody?.isKinematic() ? 'obstacle' : 'wall'
    events.emit('collision', { speed, kind })
  }

  return (
    <RigidBody
      ref={handle.body}
      type="dynamic"
      colliders={false}
      position={[...start]}
      canSleep={false}
      linearDamping={config.ball.linearDamping}
      angularDamping={config.ball.angularDamping}
      onCollisionEnter={onCollisionEnter}
    >
      <BallCollider
        args={[config.ball.radius]}
        density={config.ball.density}
        friction={config.ball.friction}
        // Трение по минимуму, упругость по максимуму: работают значения пола и стенок.
        frictionCombineRule={rapier.CoefficientCombineRule.Min}
        restitution={0}
        restitutionCombineRule={rapier.CoefficientCombineRule.Max}
      />
      <mesh ref={handle.mesh} castShadow scale={config.ball.radius}>
        <sphereGeometry args={[1, 32, 16]} />
        {/*
          В карту теней — передние грани. По умолчанию three рисует задние, то есть нижнюю
          полусферу у самого пола, и при normalBias солнца пол под центром мяча выходил
          освещённым: тень была кольцом. Сам мяч тени не принимает, акне на нём нет.
        */}
        <meshStandardMaterial color="#ffffff" roughness={0.35} shadowSide={FrontSide} />
      </mesh>
    </RigidBody>
  )
}
