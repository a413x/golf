/**
 * Жёсткая CCD мяча только там, где она нужна (N-20).
 *
 * Жёсткая CCD Rapier не даёт мячу пролететь сквозь бортик и сохраняет честный отскок, но на сетке
 * пола срезает отдельные шаги: мяч катится рывками. «Мягкая» CCD катится плавно, но гасит отскок
 * от бортиков. Поэтому перед каждым шагом проверяем, есть ли впереди, в пределах пути за шаг,
 * бортик или препятствие, и включаем жёсткую CCD только тогда.
 *
 * Проверка — шар чуть меньше мяча, приподнятый на SKIN над его центром, протянутый по
 * горизонтальной скорости. Нижняя точка такого шара выше пола, поэтому пол он не задевает,
 * а бортики, препятствия и края тоннелей — задевает.
 */
import type RAPIER from '@dimforge/rapier3d-compat'

type Rapier = typeof RAPIER

/** На сколько приподнять проверочный шар, м. Его низ должен остаться выше пола. */
const SKIN = 0.012
/** Запас по пути: проверяем на полтора шага вперёд. */
const LOOKAHEAD = 1.5

export interface BallCcd {
  /** Вызывать перед каждым шагом физики. Возвращает, включена ли CCD на этот шаг. */
  update(world: RAPIER.World, body: RAPIER.RigidBody, dt: number): boolean
}

export function createBallCcd(rapier: Rapier, radius: number): BallCcd {
  const probe = new rapier.Ball(radius - SKIN)
  const rot = { x: 0, y: 0, z: 0, w: 1 }
  return {
    update(world, body, dt) {
      const v = body.linvel()
      const speed = Math.hypot(v.x, v.z)
      // Медленный мяч за шаг сдвигается меньше половины радиуса: пролететь сквозь стенку не может.
      if (speed * dt < radius / 2) {
        if (body.isCcdEnabled()) body.enableCcd(false)
        return false
      }
      const p = body.translation()
      const hit = world.castShape(
        { x: p.x, y: p.y + SKIN, z: p.z },
        rot,
        { x: v.x / speed, y: 0, z: v.z / speed },
        probe,
        0,
        speed * dt * LOOKAHEAD + radius,
        true,
        undefined,
        undefined,
        undefined,
        body,
        (c) => !c.isSensor(),
      )
      const need = hit !== null
      if (body.isCcdEnabled() !== need) body.enableCcd(need)
      return need
    },
  }
}
