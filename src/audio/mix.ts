/** Чистая логика микса звуков: громкости, пороги и ограничение частоты. Без Howler. */

export const MIX = {
  /** Громкость удара при power = 0 и power = 1. */
  shotMin: 0.25,
  shotMax: 1,
  /** Столкновения медленнее этого порога (м/с) не звучат. */
  collisionMinSpeed: 0.4,
  /** Скорость, при которой стук звучит в полную громкость. */
  collisionFullSpeed: 8,
  /** Минимальный интервал между двумя стуками, мс. */
  collisionIntervalMs: 70,
  /** Разброс скорости воспроизведения для разнообразия: 1 ± jitter. */
  rateJitter: 0.06,
} as const

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export function shotVolume(power: number): number {
  return MIX.shotMin + (MIX.shotMax - MIX.shotMin) * clamp01(power)
}

/** 0 — стук не играть. Квадратный корень: тихие касания всё ещё слышны. */
export function collisionVolume(speed: number): number {
  if (!(speed >= MIX.collisionMinSpeed)) return 0
  return Math.sqrt(clamp01(speed / MIX.collisionFullSpeed))
}

/**
 * Ограничитель частоты повторов: true, если с прошлого разрешённого вызова
 * прошло не меньше intervalMs.
 */
export function createRateLimiter(intervalMs: number) {
  let last = -Infinity
  return (now: number): boolean => {
    if (now - last < intervalMs) return false
    last = now
    return true
  }
}

/** Фанфара — только за счёт меньше пара (F-70, architecture §10). */
export function isUnderPar(strokes: number, par: number): boolean {
  return strokes < par
}
