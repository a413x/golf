/** Пороги следа мяча (F-73): ниже minSpeed следа нет, к fullSpeed он полный. */
export const TRAIL = {
  minSpeed: 1.2,
  fullSpeed: 6,
} as const

/** Множитель видимости и ширины следа 0..1 по скорости мяча (м/с), со сглаженным краем. */
export function trailFactor(speed: number): number {
  const k = (speed - TRAIL.minSpeed) / (TRAIL.fullSpeed - TRAIL.minSpeed)
  const c = Math.min(1, Math.max(0, k))
  return c * c * (3 - 2 * c)
}
