/**
 * Петля (Kenney `spline-default-looping`) «по рельсу». На сетке из геометрии модели физический движок
 * мяч в петле не держит: на кривом полу мяч терял скорость и скатывался назад, а быстрый проходил пол
 * насквозь. Поэтому мяч, въехавший в петлю по полу, ведётся по окружности петли, а скорость меняется
 * по физике: гравитация вдоль дуги и сопротивление качению. Если в верхней части скорости не хватает,
 * чтобы мяч прижимался к полу (v² < −g·r·cos θ), мяч отпускается и падает сам; на выходе — отпускается
 * с оставшейся скоростью на соседнюю полосу.
 *
 * Геометрия петли (снята с модели, координаты модели: вход в начале координат, дорожка вдоль +z):
 * окружность в плоскости yz с центром на высоте LOOP.centerY над z = 0, по ходу петли дорожка
 * смещается по x от 0 до −1 (на соседнюю полосу).
 */
import type { XYZ } from './ball-motion'
import { rotateY } from './course'
import type { Vec3 } from './math'

export const LOOP = {
  /** Центр окружности пола над входом, м (в координатах модели, от уровня земли). */
  centerY: 2.0,
  /** Радиус поверхности пола, м. */
  floorRadius: 1.937,
  /** Сдвиг дорожки по x за полный оборот: выход на соседней полосе. */
  shiftX: -1,
  /** Зона въезда: полуширина по x, от −zBack до +zFront по z, м. */
  entry: { halfX: 0.3, zBack: 0.35, zFront: 0.08 },
  /** Минимальная скорость въезда вдоль петли, м/с: медленный мяч просто катится по полу. */
  minSpeed: 2,
} as const

/** Петля трассы: начало модели (мир) и поворот. */
export interface PlacedLoop {
  origin: Vec3
  yaw: number
}

/** Состояние ведения мяча по петле. */
export interface LoopRide {
  loop: PlacedLoop
  /** Угол по окружности от низа на входе, рад (0…2π). */
  theta: number
  /** Скорость вдоль дуги, м/с. */
  speed: number
}

export type LoopStep =
  | { kind: 'ride'; ride: LoopRide; position: XYZ; velocity: XYZ }
  | { kind: 'release'; position: XYZ; velocity: XYZ }

/** Положение центра мяча и касательная в петле при угле theta (мир). */
function pose(loop: PlacedLoop, theta: number, ballRadius: number) {
  const r = LOOP.floorRadius - ballRadius
  const local: Vec3 = [
    (LOOP.shiftX * theta) / (Math.PI * 2),
    LOOP.centerY - r * Math.cos(theta),
    r * Math.sin(theta),
  ]
  // Касательная: d/dθ, нормированная (смещение по x мало, учитываем ради точности).
  const t: Vec3 = [LOOP.shiftX / (Math.PI * 2), r * Math.sin(theta), r * Math.cos(theta)]
  const len = Math.hypot(t[0], t[1], t[2])
  const [px, py, pz] = rotateY(local, loop.yaw)
  const [tx, ty, tz] = rotateY([t[0] / len, t[1] / len, t[2] / len], loop.yaw)
  return {
    position: { x: px + loop.origin[0], y: py + loop.origin[1], z: pz + loop.origin[2] },
    tangent: { x: tx, y: ty, z: tz },
    pathPerRad: len,
  }
}

/**
 * Въехал ли мяч в петлю: в зоне въезда у пола, движется вдоль петли быстрее LOOP.minSpeed.
 * Возвращает начальное состояние ведения или null.
 */
export function enterLoop(
  loops: readonly PlacedLoop[],
  p: XYZ,
  v: XYZ,
  ballRadius: number,
): LoopRide | null {
  for (const loop of loops) {
    const [lx, ly, lz] = rotateY(
      [p.x - loop.origin[0], p.y - loop.origin[1], p.z - loop.origin[2]],
      -loop.yaw,
    )
    const [, , vz] = rotateY([v.x, v.y, v.z], -loop.yaw)
    const e = LOOP.entry
    if (Math.abs(lx) > e.halfX || lz < -e.zBack || lz > e.zFront) continue
    if (ly > 0.063 + ballRadius + 0.05 || vz < LOOP.minSpeed) continue
    return { loop, theta: 0, speed: Math.hypot(v.x, v.y, v.z) }
  }
  return null
}

/**
 * Шаг ведения по петле: новая скорость вдоль дуги (гравитация и сопротивление качению), новый угол.
 * Мяч отпускается, если пол его больше не держит или петля пройдена.
 */
export function rideLoop(
  ride: LoopRide,
  dt: number,
  gravity: number,
  rollingDecel: number,
  ballRadius: number,
): LoopStep {
  const r = LOOP.floorRadius - ballRadius
  const { theta } = ride
  // Касательная составляющая гравитации тормозит подъём и разгоняет спуск.
  let speed = ride.speed - gravity * Math.sin(theta) * dt - rollingDecel * dt
  // Держит ли пол: прижимающая сила v²/r + g·cos θ ≥ 0.
  if (speed <= 0 || speed * speed < -gravity * r * Math.cos(theta)) {
    const { position, tangent } = pose(ride.loop, theta, ballRadius)
    const s = Math.max(speed, 0)
    return {
      kind: 'release',
      position,
      velocity: { x: tangent.x * s, y: tangent.y * s, z: tangent.z * s },
    }
  }
  const next = theta + (speed * dt) / pose(ride.loop, theta, ballRadius).pathPerRad
  if (next >= Math.PI * 2) {
    const { position, tangent } = pose(ride.loop, Math.PI * 2, ballRadius)
    speed = Math.max(speed, 0)
    return {
      kind: 'release',
      position,
      velocity: { x: tangent.x * speed, y: tangent.y * speed, z: tangent.z * speed },
    }
  }
  const { position, tangent } = pose(ride.loop, next, ballRadius)
  return {
    kind: 'ride',
    ride: { ...ride, theta: next, speed },
    position,
    velocity: { x: tangent.x * speed, y: tangent.y * speed, z: tangent.z * speed },
  }
}
