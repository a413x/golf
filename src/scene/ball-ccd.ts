/**
 * Жёсткая CCD мяча только там, где она нужна (N-20).
 *
 * Жёсткая CCD Rapier не даёт мячу пролететь сквозь бортик и сохраняет честный отскок, но на сетке
 * пола срезает отдельные шаги: мяч катится рывками. «Мягкая» CCD катится плавно, но гасит отскок
 * от бортиков. Поэтому перед каждым шагом проверяем, есть ли впереди, в пределах пути за шаг,
 * бортик или препятствие, и включаем жёсткую CCD только тогда.
 *
 * Проверка — шар чуть меньше мяча, приподнятый на SKIN над его центром, протянутый вдоль
 * скорости (на горке — вдоль склона). Пол (trimesh-сетка трассы, включая горки) из проверки исключён;
 * бортики, препятствия и края тоннелей — боксы, их шар задевает.
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import { CCD_PROBE_GROUPS } from './collision-groups'

type Rapier = typeof RAPIER

/** На сколько приподнять проверочный шар, м. Его низ должен остаться выше пола. */
const SKIN = 0.012
/** Запас по пути: проверяем на полтора шага вперёд. */
const LOOKAHEAD = 1.5
/** Запас мягкой CCD вне стенок, в шагах пути. */
const SOFT_LOOKAHEAD = 1.2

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
      // Полная скорость: на горке шар идёт вдоль склона, а не горизонтально в подъём.
      const speed = Math.hypot(v.x, v.y, v.z)
      // Медленный мяч за шаг сдвигается меньше половины радиуса: пролететь сквозь стенку не может.
      if (speed * dt < radius / 2) {
        if (body.isCcdEnabled()) body.enableCcd(false)
        if (body.softCcdPrediction() !== 0) body.setSoftCcdPrediction(0)
        return false
      }
      const p = body.translation()
      const hit = world.castShape(
        { x: p.x, y: p.y + SKIN, z: p.z },
        rot,
        { x: v.x / speed, y: v.y / speed, z: v.z / speed },
        probe,
        0,
        speed * dt * LOOKAHEAD + radius,
        true,
        undefined,
        CCD_PROBE_GROUPS,
        undefined,
        body,
        // Пол трассы не считается (группа FLOOR, плюс сетка по типу — на случай мира без групп):
        // на горке проверочный шар упирался в подъём, жёсткая CCD включалась на весь подъём
        // и срезала шаги — мяч заезжал рывками и терял скорость.
        (c) => !c.isSensor() && c.shape.type !== rapier.ShapeType.TriMesh,
      )
      const need = hit !== null
      if (body.isCcdEnabled() !== need) body.enableCcd(need)
      // Без стенки впереди — мягкая CCD: Rapier заранее видит подъём горки, и быстрый мяч не
      // проваливается в его начало (иначе решатель выбрасывал его вверх). У стенки мягкая CCD
      // выключена: она гасила отскок, там работает жёсткая.
      const soft = need ? 0 : speed * dt * SOFT_LOOKAHEAD
      if (body.softCcdPrediction() !== soft) body.setSoftCcdPrediction(soft)
      return need
    },
  }
}
