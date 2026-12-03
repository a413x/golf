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
 * Застревание: на горке жёсткая CCD у бортика упирается ещё и в поднимающийся пол и обрезает
 * движение почти до нуля — мяч, ударенный в подъём под углом, стоял у бортика (плейтест «Финала
 * Египта»). Если на прошлом шаге с жёсткой CCD мяч ехал в подъём, прошёл меньше STALL пути, не дойдя до бортика,
 * из-за которого она включилась, и не отскочил (направление скорости почти то же), дальше по подъёму
 * вместо жёсткой CCD работает мягкая с запасом до бортика: решатель заранее видит стенку. Мяч, честно остановленный у бортика, до него дошёл — у него CCD остаётся.
 * Только на подъёме: без жёсткой CCD Rapier почти не применяет упругость бортика, и когда запасной
 * режим включался и на ровном полу, мяч «прилипал» к бортику вместо отскока (плейтест).
 *
 * Мяч, просевший в пол (вращение быстрого мяча, до ~1,4 см), перед жёсткой CCD поднимается на пол
 * (liftOutOfFloor): иначе она видела пол пересечённым и обрезала шаги — мяч замирал у бортика.
 *
 * Мяч, круто падающий в полёте, проверяется на пол под ним, сетки включая.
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
/** Доля пути за шаг, меньше которой мяч с жёсткой CCD считается застрявшим. */
const STALL = 0.25
/** Предел запаса мягкой CCD вместо застрявшей жёсткой, м. */
const STALL_SOFT_MAX = 0.2
/** Доля вертикальной скорости, с которой мяч считается едущим в подъём. */
const CLIMB = 0.15
/** Косинус угла между скоростями до и после шага: больше — мяч не отскочил. */
const SAME_DIRECTION = 0.9
/** Допустимое проседание мяча в пол перед включением жёсткой CCD, м. */
const FLOOR_SINK_MAX = 0.002
/** Наибольший подъём на пол, м: проседание от вращения мяча — до ~1,4 см. */
const FLOOR_LIFT_MAX = 0.015
/** Зазор под мячом, начиная с которого он считается летящим, м. */
const AIR_GAP = 0.01

export interface BallCcd {
  /** Вызывать перед каждым шагом физики. Возвращает, включена ли CCD на этот шаг. */
  update(world: RAPIER.World, body: RAPIER.RigidBody, dt: number): boolean
  /**
   * Мяч ведётся петлёй (положение задаёт core/loop.ts): CCD выключена. Жёсткая CCD у сеток петли
   * обрезала шаг, и мяч то стоял, то прыгал на шаг вперёд.
   */
  off(body: RAPIER.RigidBody): void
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
  /**
   * Поднять мяч, просевший в пол глубже FLOOR_SINK_MAX, на высоту касания: у быстро вращающегося
   * мяча решатель Rapier (подшаги, точки контакта привязаны к телу) пропускает его в пол до ~1,4 см,
   * и жёсткая CCD видела пол пересечённым и обрезала шаги — мяч замирал у бортика (плейтест «Петли»).
   * Луч видит только пол (группа FLOOR): раньше он попадал и в бортик, в который чуть заходил центр
   * мяча, и подкидывал мяч на весь радиус. Подъём не больше FLOOR_LIFT_MAX.
   */
  const liftOutOfFloor = (world: RAPIER.World, body: RAPIER.RigidBody, p: RAPIER.Vector) => {
    down.origin = p
    const floor = world.castRay(
      down,
      radius,
      true,
      undefined,
      undefined,
      undefined,
      body,
      isFloorCollider,
    )
    if (!floor) return
    const sink = radius - floor.timeOfImpact
    if (sink < FLOOR_SINK_MAX || sink > FLOOR_LIFT_MAX) return
    body.setTranslation({ x: p.x, y: p.y + sink, z: p.z }, true)
  }
  /** Прошлый шаг: положение, скорость и была ли жёсткая CCD. */
  const last = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ccd: false, wall: Infinity }
  /** wall — путь до бортика впереди, из-за которого включена жёсткая CCD (Infinity — без бортика). */
  const remember = (p: RAPIER.Vector, v: RAPIER.Vector, ccd: boolean, wall = Infinity) => {
    Object.assign(last, { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, ccd, wall })
    return ccd
  }
  /** Мяч на прошлом шаге уже ехал на мягкой CCD вместо застрявшей жёсткой. */
  let unstuck = false
  /** Мяч на прошлом шаге с жёсткой CCD почти не сдвинулся и не отскочил. */
  const stalled = (p: RAPIER.Vector, v: RAPIER.Vector, dt: number) => {
    if (!last.ccd) return false
    const lastSpeed = Math.hypot(last.vx, last.vy, last.vz)
    // Только на подъёме: на ровном полу у бортика CCD нужна всегда (пробивание, отскок).
    if (last.vy < CLIMB * lastSpeed) return false
    const moved = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)
    if (moved >= lastSpeed * dt * STALL) return false
    // Дошёл до бортика — его остановила CCD у стенки, это не застревание.
    if (moved + radius / 2 >= last.wall) return false
    const speed = Math.hypot(v.x, v.y, v.z)
    const dot = v.x * last.vx + v.y * last.vy + v.z * last.vz
    return speed > 0 && dot > SAME_DIRECTION * speed * lastSpeed
  }
  return {
    off(body) {
      if (body.isCcdEnabled()) body.enableCcd(false)
      if (body.softCcdPrediction() !== 0) body.setSoftCcdPrediction(0)
      remember(body.translation(), body.linvel(), false)
      unstuck = false
    },
    update(world, body, dt) {
      const v = body.linvel()
      // Полная скорость: на горке шар идёт вдоль склона, а не горизонтально в подъём.
      const speed = Math.hypot(v.x, v.y, v.z)
      // Медленный мяч за шаг сдвигается меньше половины радиуса: пролететь сквозь стенку не может.
      if (speed * dt < radius / 2) {
        if (body.isCcdEnabled()) body.enableCcd(false)
        if (body.softCcdPrediction() !== 0) body.setSoftCcdPrediction(0)
        return remember(body.translation(), v, false)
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
      // Падающий мяч: пол впереди (группа FLOOR, сетки тоже). Сорвавшийся с верха петли мяч падал
      // на сетку пола сплайн-детали и проходил её насквозь: боксов-страховки под ней нет.
      const landing =
        hit === null && v.y < -speed / 2 && airborne(world, body, p)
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
      // Застрял на подъёме у бортика — дальше по подъёму едет на мягкой CCD, пока бортик рядом.
      unstuck =
        hit !== null && landing === null && v.y >= CLIMB * speed && (unstuck || stalled(p, v, dt))
      const need = !unstuck && (hit !== null || landing !== null)
      if (need && hit !== null) liftOutOfFloor(world, body, p)
      if (body.isCcdEnabled() !== need) body.enableCcd(need)
      // Без стенки впереди — мягкая CCD: Rapier заранее видит подъём горки, и быстрый мяч не
      // проваливается в его начало (иначе решатель выбрасывал его вверх). У стенки мягкая CCD
      // выключена: она гасила отскок, там работает жёсткая.
      // Вместо застрявшей жёсткой — мягкая с запасом до бортика: решатель заранее видит его
      // и не даёт мячу войти в него (жёсткая на вогнутом склоне упиралась в пол).
      const soft = need
        ? 0
        : unstuck && hit
          ? Math.min(hit.time_of_impact + speed * dt, STALL_SOFT_MAX)
          : Math.min(speed * dt * SOFT_LOOKAHEAD, SOFT_MAX)
      if (body.softCcdPrediction() !== soft) body.setSoftCcdPrediction(soft)
      return remember(p, v, need, hit ? hit.time_of_impact : Infinity)
    },
  }
}
