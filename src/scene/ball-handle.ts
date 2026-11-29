import type { RapierRigidBody } from '@react-three/rapier'
import { useMemo, useRef, type RefObject } from 'react'
import type { Mesh } from 'three'

/**
 * Всё, что нужно вводу, камере и эффектам, чтобы работать с мячом.
 * Можно ли бить, решает фаза в stores/game.ts: удар разрешён только в 'aiming' без паузы.
 */
export interface BallHandle {
  body: RefObject<RapierRigidBody | null>
  /** Визуальный меш: его мировая позиция интерполирована между шагами физики. */
  mesh: RefObject<Mesh | null>
  /** Мяч сейчас в сенсоре лунки. Пишет Level, читает Ball при остановке. */
  inCup: { current: boolean }
}

export function useBallHandle(): BallHandle {
  const body = useRef<RapierRigidBody>(null)
  const mesh = useRef<Mesh>(null)
  return useMemo(() => ({ body, mesh, inCup: { current: false } }), [])
}

const ZERO = { x: 0, y: 0, z: 0 }

/** Поставить мяч в точку и остановить. */
export function placeBall(handle: BallHandle, [x, y, z]: readonly [number, number, number]) {
  const body = handle.body.current
  if (!body) return
  body.setTranslation({ x, y, z }, true)
  body.setLinvel(ZERO, true)
  body.setAngvel(ZERO, true)
  handle.inCup.current = false
}
