/**
 * «Бочка» — дорожка, закрученная вокруг своей оси на полный оборот (тайл `barrel-roll`). Ось — на высоте
 * центра мяча, лежащего на полу (axisY): мяч, летящий прямо, остаётся на оси, а дорожка поворачивается
 * вокруг него. Пол и бортики описаны формулой, а не сеткой: на сетке с такой закруткой треугольники
 * давали мячу случайные толчки.
 *
 * Каждый шаг: в системе дорожки (повёрнутой на угол θ в точке мяча) пол — плоскость y = FLOOR_TOP
 * шириной ±HALF, бортики — стенки x = ±HALF до WALL_TOP. Мяч, ушедший в пол, выталкивается по нормали
 * пола, скорость в пол гасится (без трения: поворачивающийся пол не тащит мяч вбок, траектория
 * сохраняется); о бортик мяч отскакивает. Всё остальное — гравитация и скорость мяча: на перевёрнутой
 * части медленный мяч падает в открытую сторону дорожки, быстрый успевает пролететь.
 *
 * Координаты бочки: начало — середина торца на входе на уровне земли, дорожка вдоль +z; при угле θ
 * нормаль пола (sin θ, cos θ, 0), θ = 2π·turns·z/length.
 */
import type { XYZ } from './ball-motion'
import { FLOOR_TOP, rotateY } from './course'
import type { Vec3 } from './math'

export const BARREL = {
  /** Полуширина дорожки между бортиками, м. */
  half: 0.4,
  /** Верх бортиков над полом в системе дорожки, м. */
  wallTop: 0.3,
  /** Отскок от бортика. */
  wallRestitution: 0.5,
} as const

/** Бочка трассы: начало (мир), поворот, длина, число оборотов, высота оси над основанием. */
export interface PlacedBarrel {
  origin: Vec3
  yaw: number
  length: number
  turns: number
  axisY: number
}

/**
 * Поправка мяча в бочке перед шагом физики: положение и скорость после столкновения с полом
 * и бортиками. null — мяч не в бочке или ни во что не упёрся.
 */
export function constrainBarrel(
  barrels: readonly PlacedBarrel[],
  p: XYZ,
  v: XYZ,
  ballRadius: number,
): { position: XYZ; velocity: XYZ } | null {
  for (const b of barrels) {
    const [lx, ly, lz] = rotateY([p.x - b.origin[0], p.y - b.origin[1], p.z - b.origin[2]], -b.yaw)
    if (lz < 0 || lz > b.length) continue
    const [vx, vy, vz] = rotateY([v.x, v.y, v.z], -b.yaw)
    const t = (Math.PI * 2 * b.turns * lz) / b.length
    const c = Math.cos(t)
    const s = Math.sin(t)
    // Система дорожки: оси «вбок» (c, −s) и «вверх» (s, c) в плоскости xy бочки, начало на оси.
    const dy = ly - b.axisY
    let x = lx * c - dy * s
    let y = lx * s + dy * c + b.axisY
    let ux = vx * c - vy * s
    let uy = vx * s + vy * c
    let hit = false
    const r = ballRadius
    const inLane = Math.abs(x) <= BARREL.half
    // Пол: мяч над полом дорожки и ушёл в него (не глубже радиуса — снизу пола мяч просто падает).
    const floor = FLOOR_TOP + r
    if (inLane && y < floor && y > FLOOR_TOP - r) {
      y = floor
      if (uy < 0) uy = 0
      hit = true
    }
    // Бортики: мяч у стенки изнутри дорожки, ниже её верха.
    if (y > FLOOR_TOP - r && y < BARREL.wallTop + r) {
      const lim = BARREL.half - r
      if (x > lim && x < BARREL.half + r) {
        x = lim
        if (ux > 0) ux = -ux * BARREL.wallRestitution
        hit = true
      } else if (x < -lim && x > -BARREL.half - r) {
        x = -lim
        if (ux < 0) ux = -ux * BARREL.wallRestitution
        hit = true
      }
    }
    if (!hit) return null
    // Обратно в систему бочки и в мир.
    const ndy = y - b.axisY
    const nlx = x * c + ndy * s
    const nly = -x * s + ndy * c + b.axisY
    const nvx = ux * c + uy * s
    const nvy = -ux * s + uy * c
    const [wx, wy, wz] = rotateY([nlx, nly, lz], b.yaw)
    const [wvx, wvy, wvz] = rotateY([nvx, nvy, vz], b.yaw)
    return {
      position: { x: wx + b.origin[0], y: wy + b.origin[1], z: wz + b.origin[2] },
      velocity: { x: wvx, y: wvy, z: wvz },
    }
  }
  return null
}
