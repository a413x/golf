/**
 * «Бочка» — дорожка, закрученная вокруг своей оси на полный оборот (Kenney
 * `spline-default-straight-skew-left-side`: четверть оборота на детали, четыре детали подряд). На
 * перевёрнутой части физический мяч упал бы с открытой дорожки, поэтому мяч, въехавший в бочку по полу,
 * ведётся вдоль неё, как в петле (core/loop.ts): центр мяча — над полом, который поворачивается вокруг
 * оси дорожки, скорость вдоль дорожки гаснет от сопротивления качению, но не ниже ROLL.keepSpeed —
 * мяч не останавливается вверх ногами. На концах мяч отпускается строго вдоль дорожки. Бочка проходится
 * и задом наперёд.
 *
 * Координаты бочки: начало — середина торца на входе на уровне земли, дорожка вдоль +z, ось вращения —
 * линия x = 0, y = 0 (пол модели на высоте FLOOR_TOP над ней). Поворот пола: при угле θ нормаль пола
 * (sin θ, cos θ, 0), θ растёт от 0 до 2π·turns по длине.
 */
import type { XYZ } from './ball-motion'
import { FLOOR_TOP, rotateY } from './course'
import type { Vec3 } from './math'

export const ROLL = {
  /** Зона въезда: полуширина по x, от −zBack до +zFront по z от торца, м; подскок до maxHop. */
  entry: { halfX: 0.38, zBack: 0.35, zFront: 0.08, maxHop: 0.8 },
  /**
   * Минимальная скорость въезда вдоль дорожки, м/с. Почти любая: пола у бочки нет, медленный мяч,
   * которого она не подхватила, провалился бы.
   */
  minSpeed: 0.2,
  /** Ниже этой скорости мяч в бочке не замедляется: не застревает вверх ногами. */
  keepSpeed: 1.5,
} as const

/** Бочка трассы: начало (мир), поворот, длина, число оборотов. */
export interface PlacedRoll {
  origin: Vec3
  yaw: number
  length: number
  turns: number
}

export interface RollRide {
  roll: PlacedRoll
  /** Путь вдоль оси от торца на входе, м. */
  s: number
  /** 1 — от входа к выходу, −1 — задом наперёд. */
  dir: 1 | -1
  /** Скорость вдоль оси, м/с. */
  speed: number
}

export type RollStep =
  | { kind: 'ride'; ride: RollRide; position: XYZ; velocity: XYZ }
  | { kind: 'release'; position: XYZ; velocity: XYZ }

/** Положение центра мяча и скорость при пути s (мир). */
function pose(roll: PlacedRoll, s: number, axial: number, ballRadius: number) {
  const r = FLOOR_TOP + ballRadius
  const k = (Math.PI * 2 * roll.turns) / roll.length
  const theta = k * s
  const local: Vec3 = [r * Math.sin(theta), r * Math.cos(theta), s]
  // Производная по пути, умноженная на скорость вдоль оси: мяч идёт по винтовой линии.
  const vel: Vec3 = [r * Math.cos(theta) * k * axial, -r * Math.sin(theta) * k * axial, axial]
  const [px, py, pz] = rotateY(local, roll.yaw)
  const [vx, vy, vz] = rotateY(vel, roll.yaw)
  return {
    position: { x: px + roll.origin[0], y: py + roll.origin[1], z: pz + roll.origin[2] },
    velocity: { x: vx, y: vy, z: vz },
  }
}

/**
 * Въехал ли мяч в бочку: у торца входа движется вдоль +z или у торца выхода — назад. Зона впереди
 * продлена на путь за шаг dt (как у петли): мяч, проскочивший её за шаг, ведётся с текущего места.
 */
export function enterRoll(
  rolls: readonly PlacedRoll[],
  p: XYZ,
  v: XYZ,
  ballRadius: number,
  dt = 0,
): RollRide | null {
  for (const roll of rolls) {
    const [lx, ly, lz] = rotateY(
      [p.x - roll.origin[0], p.y - roll.origin[1], p.z - roll.origin[2]],
      -roll.yaw,
    )
    const [, , vz] = rotateY([v.x, v.y, v.z], -roll.yaw)
    const e = ROLL.entry
    if (Math.abs(lx) > e.halfX || ly > FLOOR_TOP + ballRadius + e.maxHop) continue
    const reach = Math.abs(vz) * dt * 1.5
    const speed = Math.max(Math.abs(vz), ROLL.keepSpeed)
    if (lz >= -e.zBack && lz <= e.zFront + reach && vz >= ROLL.minSpeed)
      return { roll, s: Math.max(lz, 0), dir: 1, speed }
    const end = roll.length
    if (lz <= end + e.zBack && lz >= end - e.zFront - reach && vz <= -ROLL.minSpeed)
      return { roll, s: Math.min(lz, end), dir: -1, speed }
  }
  return null
}

/** Шаг ведения по бочке: новая скорость (сопротивление качению), новое место; на концах — отпустить. */
export function rideRoll(
  ride: RollRide,
  dt: number,
  rollingDecel: number,
  ballRadius: number,
): RollStep {
  const speed = Math.max(ride.speed - rollingDecel * dt, Math.min(ride.speed, ROLL.keepSpeed))
  const s = ride.s + ride.dir * speed * dt
  const end = ride.dir === 1 ? ride.roll.length : 0
  if ((ride.dir === 1 && s >= end) || (ride.dir === -1 && s <= end)) {
    // На выезде — по центру дорожки, пол снова снизу, скорость строго вдоль оси.
    const { position } = pose(ride.roll, end, speed * ride.dir, ballRadius)
    const [vx, , vz] = rotateY([0, 0, speed * ride.dir], ride.roll.yaw)
    return { kind: 'release', position, velocity: { x: vx, y: 0, z: vz } }
  }
  const { position, velocity } = pose(ride.roll, s, speed * ride.dir, ballRadius)
  return { kind: 'ride', ride: { ...ride, s, speed }, position, velocity }
}
