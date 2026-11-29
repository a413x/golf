import type { RapierRigidBody } from '@react-three/rapier'
import { useMemo, useRef, type RefObject } from 'react'
import type { Mesh } from 'three'

/**
 * Временное локальное состояние «можно бить / мяч катится».
 * TODO(волна 3): заменить на фазы из stores/game.ts: canShoot = phase === 'aiming',
 * удар → shoot(impulse), остановка → ballStopped(position).
 */
export interface BallStatus {
  canShoot: boolean
}

/** Всё, что нужно вводу и камере, чтобы работать с мячом. */
export interface BallHandle {
  body: RefObject<RapierRigidBody | null>
  /** Визуальный меш: его мировая позиция интерполирована между шагами физики. */
  mesh: RefObject<Mesh | null>
  status: BallStatus
}

export function useBallHandle(): BallHandle {
  const body = useRef<RapierRigidBody>(null)
  const mesh = useRef<Mesh>(null)
  return useMemo(() => ({ body, mesh, status: { canShoot: true } }), [])
}
