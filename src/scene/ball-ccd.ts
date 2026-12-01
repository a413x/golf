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
 *
 * Невидимые потолки над горкой и площадкой — в группе пола, но быстрый мяч слетает с гребня горки
 * прямо в них, и мягкая CCD пропускала его в потолок глубже центра. Поэтому, когда мяч летит вверх,
 * отдельно проверяем коллайдеры группы пола выше мяча — это только потолки. Только в полёте:
 * на полу жёсткая CCD срезает шаги о сетку, и мяч на выпуклом верху горки полз рывками.
 * Так же мяч, круто падающий в полёте, проверяется на пол под ним, сетки включая.
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import { CCD_LID_PROBE_GROUPS, CCD_PROBE_GROUPS, isFloorCollider } from './collision-groups'

type Rapier = typeof RAPIER

/** На сколько приподнять проверочный шар, м. Его низ должен остаться выше пола. */
const SKIN = 0.012
/** Запас по пути: проверяем на полтора шага вперёд. */
const LOOKAHEAD = 1.5
/** Запас мягкой CCD вне стенок, в шагах пути. */
const SOFT_LOOKAHEAD = 1.2
/**
 * Предел запаса мягкой CCD, м. Большой запас (17 см на скорости) заранее находил контакт с рёбрами
 * боксов-страховки под полом: на стыке прямой и лунки они подбрасывали приземлившийся мяч (плейтест,
 * мяч улетал за трассу). Подъёмы горок ведёт followRisingFloor, большой запас не нужен.
 */
const SOFT_MAX = 0.03
/** Зазор под мячом, начиная с которого он считается летящим, м. */
const AIR_GAP = 0.01

export interface BallCcd {
  /** Вызывать перед каждым шагом физики. Возвращает, включена ли CCD на этот шаг. */
  update(world: RAPIER.World, body: RAPIER.RigidBody, dt: number): boolean
}

export function createBallCcd(rapier: Rapier, radius: number): BallCcd {
  const probe = new rapier.Ball(radius - SKIN)
  const rot = { x: 0, y: 0, z: 0, w: 1 }
  const down = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  /** Мяч в воздухе: под ним нет пола ближе AIR_GAP. На полу жёсткая CCD срезала бы шаги о сетку. */
  const airborne = (world: RAPIER.World, body: RAPIER.RigidBody, p: RAPIER.Vector) => {
    down.origin = p
    return !world.castRay(down, radius + AIR_GAP, true, undefined, undefined, undefined, body)
  }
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
        // Сетки бортиков сплайн-деталей (обычная группа) проверка видит; сетки пола — нет.
        (c) => !c.isSensor() && !(c.shape.type === rapier.ShapeType.TriMesh && isFloorCollider(c)),
      )
      const lid =
        hit === null && v.y > 0 && airborne(world, body, p)
          ? world.castShape(
              { x: p.x, y: p.y + SKIN, z: p.z },
              rot,
              { x: v.x / speed, y: v.y / speed, z: v.z / speed },
              probe,
              0,
              speed * dt * LOOKAHEAD + radius,
              true,
              undefined,
              CCD_LID_PROBE_GROUPS,
              undefined,
              body,
              (c) =>
                !c.isSensor() &&
                c.shape.type !== rapier.ShapeType.TriMesh &&
                c.translation().y > p.y + radius,
            )
          : null
      // Падающий мяч: пол впереди (группа FLOOR, сетки тоже). Сорвавшийся с верха петли мяч падал
      // на сетку пола сплайн-детали и проходил её насквозь: боксов-страховки под ней нет.
      const landing =
        hit === null && lid === null && v.y < -speed / 2 && airborne(world, body, p)
          ? world.castShape(
              { x: p.x, y: p.y, z: p.z },
              rot,
              { x: v.x / speed, y: v.y / speed, z: v.z / speed },
              probe,
              0,
              speed * dt * LOOKAHEAD + radius,
              true,
              undefined,
              CCD_LID_PROBE_GROUPS,
              undefined,
              body,
              (c) => !c.isSensor(),
            )
          : null
      const need = hit !== null || lid !== null || landing !== null
      if (body.isCcdEnabled() !== need) body.enableCcd(need)
      // Без стенки впереди — мягкая CCD: Rapier заранее видит подъём горки, и быстрый мяч не
      // проваливается в его начало (иначе решатель выбрасывал его вверх). У стенки мягкая CCD
      // выключена: она гасила отскок, там работает жёсткая.
      const soft = need ? 0 : Math.min(speed * dt * SOFT_LOOKAHEAD, SOFT_MAX)
      if (body.softCcdPrediction() !== soft) body.setSoftCcdPrediction(soft)
      return need
    },
  }
}
