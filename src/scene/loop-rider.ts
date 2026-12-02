/**
 * Ведение мяча по петлям трассы перед каждым шагом физики (core/loop.ts): общий для Ball.tsx
 * и тестовых миров. Пока мяч в петле, его положение и скорость задаются здесь, сопротивление
 * качению и подъём по горке (followRisingFloor) к нему не применяются.
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import { enterLoop, rideLoop, type LoopRide, type PlacedLoop } from '../core/loop'

export interface LoopRider {
  /** Вызывать перед шагом физики. true — мяч ведётся петлёй на этом шаге. */
  step(body: RAPIER.RigidBody, dt: number): boolean
  /** Сброс (новая лунка, возврат мяча). */
  reset(): void
}

export function createLoopRider(
  loops: readonly PlacedLoop[],
  ballRadius: number,
  gravity: () => number,
  rollingDecel: () => number,
): LoopRider {
  let ride: LoopRide | null = null
  return {
    step(body, dt) {
      if (loops.length === 0) return false
      if (!ride) ride = enterLoop(loops, body.translation(), body.linvel(), ballRadius, dt)
      if (!ride) return false
      const next = rideLoop(ride, dt, gravity(), rollingDecel(), ballRadius)
      body.setTranslation(next.position, true)
      body.setLinvel(next.velocity, true)
      const { x, z } = next.velocity
      // Мяч катится без проскальзывания вдоль дорожки.
      body.setAngvel({ x: z / ballRadius, y: 0, z: -x / ballRadius }, true)
      ride = next.kind === 'ride' ? next.ride : null
      return next.kind === 'ride'
    },
    reset() {
      ride = null
    },
  }
}
