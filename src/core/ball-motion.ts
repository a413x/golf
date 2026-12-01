/**
 * Чистая логика движения мяча, общая для сцены (Ball.tsx) и тестов физики.
 * Без React/three: векторы — простые объекты {x, y, z}, как их отдаёт Rapier.
 */

export interface XYZ {
  x: number
  y: number
  z: number
}

/**
 * Сопротивление качению: уменьшает скорость (вдоль её направления) на decel·dt, не ниже нуля.
 * Угловую скорость масштабируем тем же множителем, чтобы мяч продолжал катиться без проскальзывания.
 * Возвращает множитель (1 — без изменений).
 */
export function rollingResistanceFactor(linvel: XYZ, decel: number, dt: number): number {
  // Полная скорость, а не горизонтальная: на горке скорость направлена вдоль склона, и если
  // уменьшать только x и z, вектор задирается круче склона — мяч подпрыгивал и тормозил.
  const speed = Math.hypot(linvel.x, linvel.y, linvel.z)
  if (speed <= 1e-6 || decel <= 0) return 1
  return Math.max(speed - decel * dt, 0) / speed
}

/** Детектор остановки (F-06): скорость ниже порога заданное число шагов подряд. */
export class StopDetector {
  private slowSteps = 0

  reset(): void {
    this.slowSteps = 0
  }

  /** Вызывается каждый шаг физики. true — пора остановить мяч. */
  step(linvel: XYZ, threshold: number, steps: number): boolean {
    const speed = Math.hypot(linvel.x, linvel.y, linvel.z)
    if (speed < threshold) this.slowSteps++
    else this.slowSteps = 0
    return this.slowSteps >= steps
  }
}

/** Мяч считается катящимся по полу, если его низ не выше пола на столько, м. */
const ON_FLOOR_GAP = 0.02
/** Насколько мяч может уйти под пол за шаг, пока Rapier сам справляется, м. */
const MAX_SINK = 0.01
/** Круче этого подъём за шаг — не горка, а ступенька или бортик приподнятого тайла. */
const MAX_RISE = 1
/** Вертикальная скорость вниз, м/с, выше которой мяч падает, а не катится. */
const MAX_FALL = 0.5

/**
 * Быстрый мяч на подъёме горки. За шаг физики мяч на 12–25 м/с проходит 20–40 см и целиком уходит
 * в вогнутое подножие горки: Rapier не успевает поднять его по склону, страховочные боксы под полом
 * выталкивают мяч назад, и он «врезается» в горку. Поэтому перед шагом, если мяч катится по полу
 * и за шаг ушёл бы под поднимающийся пол, поворачиваем скорость к точке над полом через шаг —
 * модуль сохраняем, дальше подъём тормозит гравитация. Ступеньки круче MAX_RISE (край приподнятого
 * тайла за бортиком) не трогаем. Возвращает новую скорость или null, если править не нужно.
 */
export function followRisingFloor(
  p: XYZ,
  v: XYZ,
  radius: number,
  dt: number,
  floorAt: (x: number, z: number) => number | null,
): XYZ | null {
  // Падающий мяч (приземление после прыжка) не трогаем: это не качение в подъём.
  if (v.y < -MAX_FALL) return null
  const h0 = floorAt(p.x, p.z)
  if (h0 === null || p.y - radius - h0 > ON_FLOOR_GAP) return null
  const dx = v.x * dt
  const dz = v.z * dt
  const run = Math.hypot(dx, dz)
  if (run < 1e-6) return null
  const h1 = floorAt(p.x + dx, p.z + dz)
  if (h1 === null || h1 <= h0 || (h1 - h0) / run > MAX_RISE) return null
  const rise = h1 + radius - p.y
  if (rise - v.y * dt <= MAX_SINK) return null
  const speed = Math.hypot(v.x, v.y, v.z)
  const len = Math.hypot(dx, rise, dz)
  return { x: (dx / len) * speed, y: (rise / len) * speed, z: (dz / len) * speed }
}

/**
 * Невидимый потолок полёта (FLIGHT_CEILING): центр мяча не поднимается выше потолка над своей
 * клеткой. Если за шаг мяч поднялся бы выше, вертикальная скорость урезается так, чтобы он лишь
 * дошёл до потолка, — как при касании потолка. Проверка геометрическая, перед шагом:
 * коллайдеры-потолки над всей трассой не нужны. Возвращает новую скорость или null.
 */
export function capFlight(
  p: XYZ,
  v: XYZ,
  dt: number,
  ceilingAt: (x: number, z: number) => number | null,
): XYZ | null {
  if (v.y <= 0) return null
  const top = ceilingAt(p.x + v.x * dt, p.z + v.z * dt) ?? ceilingAt(p.x, p.z)
  if (top === null || p.y + v.y * dt <= top) return null
  return { x: v.x, y: Math.max(0, (top - p.y) / dt), z: v.z }
}

/** Поправки скорости перед шагом физики: подъём по горке и потолок полёта. null — без изменений. */
export function guideBall(
  p: XYZ,
  v: XYZ,
  radius: number,
  dt: number,
  floorAt: (x: number, z: number) => number | null,
  ceilingAt: (x: number, z: number) => number | null,
): XYZ | null {
  const up = followRisingFloor(p, v, radius, dt, floorAt)
  const capped = capFlight(p, up ?? v, dt, ceilingAt)
  return capped ?? up
}
