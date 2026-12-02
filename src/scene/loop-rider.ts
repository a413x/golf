/**
 * Ведение мяча по петлям и бочкам трассы перед каждым шагом физики (core/loop.ts, core/roll.ts): общий для Ball.tsx
 * и тестовых миров. Пока мяч в петле, его положение и скорость задаются здесь, сопротивление
 * качению и подъём по горке (followRisingFloor) к нему не применяются.
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import { enterLoop, rideLoop, type LoopRide, type PlacedLoop } from '../core/loop'
import { enterRoll, rideRoll, type PlacedRoll, type RollRide } from '../core/roll'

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
  rolls: readonly PlacedRoll[] = [],
): LoopRider {
  let ride: LoopRide | null = null
  let roll: RollRide | null = null
  /** Положение и скорость от петли или бочки; мяч катится без проскальзывания вдоль дорожки. */
  const apply = (
    body: RAPIER.RigidBody,
    next: {
      position: { x: number; y: number; z: number }
      velocity: { x: number; y: number; z: number }
    },
  ) => {
    body.setTranslation(next.position, true)
    body.setLinvel(next.velocity, true)
    const { x, z } = next.velocity
    body.setAngvel({ x: z / ballRadius, y: 0, z: -x / ballRadius }, true)
  }
  return {
    step(body, dt) {
      if (loops.length === 0 && rolls.length === 0) return false
      if (!ride && !roll) {
        ride = enterLoop(loops, body.translation(), body.linvel(), ballRadius, dt)
        if (!ride) roll = enterRoll(rolls, body.translation(), body.linvel(), ballRadius, dt)
      }
      if (ride) {
        const next = rideLoop(ride, dt, gravity(), rollingDecel(), ballRadius)
        apply(body, next)
        ride = next.kind === 'ride' ? next.ride : null
        return next.kind === 'ride'
      }
      if (roll) {
        const next = rideRoll(roll, dt, rollingDecel(), ballRadius)
        apply(body, next)
        roll = next.kind === 'ride' ? next.ride : null
        return next.kind === 'ride'
      }
      return false
    },
    reset() {
      ride = null
      roll = null
    },
  }
}
