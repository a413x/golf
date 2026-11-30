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
