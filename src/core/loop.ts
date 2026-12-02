/**
 * Петля (Kenney `spline-default-looping`) «по рельсу». На сетке из геометрии модели физический движок
 * мяч в петле не держит: на кривом полу мяч терял скорость и скатывался назад, а быстрый проходил пол
 * насквозь. Поэтому мяч, въехавший в петлю по полу, ведётся по окружности петли, а скорость меняется
 * по физике: гравитация вдоль дуги и сопротивление качению. Если в верхней части скорости не хватает,
 * чтобы мяч прижимался к полу (v² < −g·r·cos θ), мяч отпускается и падает сам; на выходе — отпускается
 * с оставшейся скоростью на соседнюю полосу. Петля проходится и задом наперёд: мяч, пущенный назад
 * по полосе выхода, ведётся по окружности обратно и выезжает на полосу входа (без этого быстрый мяч
 * на сетке проходил пол насквозь и улетал за трассу).
 *
 * Геометрия петли (снята с модели, координаты модели: вход в начале координат, дорожка вдоль +z):
 * окружность в плоскости yz с центром на высоте LOOP.centerY над z = 0, по ходу петли дорожка
 * смещается по x от 0 до −1 (на соседнюю полосу).
 */
import type { XYZ } from './ball-motion'
import { FLOOR_TOP, rotateY } from './course'
import type { Vec3 } from './math'

export const LOOP = {
  /** Центр окружности пола над входом, м (в координатах модели, от уровня земли). */
  centerY: 2.0,
  /** Радиус поверхности пола, м. */
  floorRadius: 1.937,
  /** Сдвиг дорожки по x за полный оборот: выход на соседней полосе. */
  shiftX: -1,
  /** Зона въезда: полуширина по x, от −zBack до +zFront по z, м. */
  entry: { halfX: 0.38, zBack: 0.35, zFront: 0.08, maxHop: 0.8 },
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
  /** Направление: 1 — от входа к выходу (θ растёт), −1 — задом наперёд (θ убывает). */
  dir: 1 | -1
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
 * Въехал ли мяч в петлю: у пола в зоне входа, движется вдоль петли (+z) быстрее LOOP.minSpeed, —
 * или в зоне выхода (полоса x = shiftX), движется назад (−z). Возвращает начальное состояние или null.
 *
 * Зона впереди продлена на путь мяча за шаг dt: мяч, развёрнутый в начале петли (бустер сразу
 * за петлёй, пройденной задом), за один шаг проскакивал короткую зону въезда и ехал вверх по сетке
 * петли — движок его там не держит, и мяч улетал за трассу. Проскочивший мяч ведётся с того места
 * дуги, где он сейчас.
 */
export function enterLoop(
  loops: readonly PlacedLoop[],
  p: XYZ,
  v: XYZ,
  ballRadius: number,
  dt = 0,
): LoopRide | null {
  const r = LOOP.floorRadius - ballRadius
  for (const loop of loops) {
    const [lx, ly, lz] = rotateY(
      [p.x - loop.origin[0], p.y - loop.origin[1], p.z - loop.origin[2]],
      -loop.yaw,
    )
    const [, , vz] = rotateY([v.x, v.y, v.z], -loop.yaw)
    const e = LOOP.entry
    // Подпрыгнувший мяч (отскок от бортика на скорости) тоже ведётся: иначе он влетал в петлю
    // по физике сетки и проваливался.
    if (ly > 0.063 + ballRadius + LOOP.entry.maxHop) continue
    const speed = Math.hypot(v.x, v.y, v.z)
    const reach = Math.abs(vz) * dt * 1.5
    // Вход: полоса x = 0, перед петлёй (z ≤ 0), движется вперёд.
    if (Math.abs(lx) <= e.halfX && lz >= -e.zBack && lz <= e.zFront + reach && vz >= LOOP.minSpeed)
      return { loop, theta: Math.max(lz, 0) / r, dir: 1, speed }
    // Выход задом наперёд: полоса x = shiftX, за петлёй (z ≥ 0), движется назад.
    if (
      Math.abs(lx - LOOP.shiftX) <= e.halfX &&
      lz <= e.zBack &&
      lz >= -e.zFront - reach &&
      vz <= -LOOP.minSpeed
    )
      return { loop, theta: Math.PI * 2 - Math.max(-lz, 0) / r, dir: -1, speed }
  }
  return null
}

/**
 * Куда по x (координаты петли) и через сколько секунд упадёт мяч, сорвавшийся в точке theta
 * со скоростью (vy, vz): полёт по параболе в плоскости петли до её окружности (пол петли, там
 * дорожка на x = shiftX·θ/2π) или до пола внизу — там полоса, с которой мяч въехал.
 */
function landingX(
  theta: number,
  vy: number,
  vz: number,
  gravity: number,
  ballRadius: number,
  dir: 1 | -1,
): { x: number; time: number } {
  const r = LOOP.floorRadius - ballRadius
  const bottom = FLOOR_TOP + ballRadius
  let y = LOOP.centerY - r * Math.cos(theta)
  let z = r * Math.sin(theta)
  let inside = false
  const h = 1 / 240
  let t = 0
  while (t < 3) {
    t += h
    vy -= gravity * h
    y += vy * h
    z += vz * h
    if (y <= bottom) break
    const d = Math.hypot(z, LOOP.centerY - y)
    if (d < r - 0.02) inside = true
    else if (inside && d >= r) {
      // Угол точки окружности: z > 0 — первая половина (0…π), z < 0 — вторая (π…2π).
      let a = Math.atan2(z, LOOP.centerY - y)
      if (a < 0) a += Math.PI * 2
      return { x: (LOOP.shiftX * a) / (Math.PI * 2), time: t }
    }
  }
  return { x: dir === 1 ? 0 : LOOP.shiftX, time: t }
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
  const { theta, dir } = ride
  // Касательная составляющая гравитации тормозит подъём и разгоняет спуск (с учётом направления).
  let speed = ride.speed - dir * gravity * Math.sin(theta) * dt - rollingDecel * dt
  // Держит ли пол: прижимающая сила v²/r + g·cos θ ≥ 0.
  if (speed <= 0 || speed * speed < -gravity * r * Math.cos(theta)) {
    const { position, tangent } = pose(ride.loop, theta, ballRadius)
    const s = Math.max(speed, 0) * dir
    // Сорвавшийся мяч летит внутри петли и падает на её пол — а дорожка по ходу петли смещается
    // вбок, и мяч, летящий прямо, падал мимо пола: на бортики между полосами внизу или за край
    // противоположной половины (сорвавшись за верхом) — и улетал за трассу. Поэтому вбок он летит
    // так, чтобы упасть на дорожку там, где приземлится (landingX).
    const [, , vzl] = rotateY([tangent.x * s, 0, tangent.z * s], -ride.loop.yaw)
    const landing = landingX(theta, tangent.y * s, vzl, gravity, ballRadius, dir)
    const x0 = (LOOP.shiftX * theta) / (Math.PI * 2)
    const [sx, , sz] = rotateY(
      [landing.time > 0 ? (landing.x - x0) / landing.time : 0, 0, 0],
      ride.loop.yaw,
    )
    const vy = tangent.y * s
    // Касательная в мире: её боковую (по x петли) часть заменяем.
    const [, , tz] = rotateY([tangent.x * s, 0, tangent.z * s], -ride.loop.yaw)
    const [fx, , fz] = rotateY([0, 0, tz], ride.loop.yaw)
    return {
      kind: 'release',
      position,
      velocity: { x: fx + sx, y: vy, z: fz + sz },
    }
  }
  const next = theta + (dir * speed * dt) / pose(ride.loop, theta, ballRadius).pathPerRad
  const end = dir === 1 ? Math.PI * 2 : 0
  if ((dir === 1 && next >= end) || (dir === -1 && next <= end)) {
    // На выезде — ровно по центру полосы и строго вдоль неё: у касательной петли есть составляющая
    // вбок (смещение на соседнюю полосу), с ней мяч уходил к бортику и мимо следующего въезда.
    const { position } = pose(ride.loop, end, ballRadius)
    const [ax, , az] = rotateY([0, 0, Math.max(speed, 0) * dir], ride.loop.yaw)
    return { kind: 'release', position, velocity: { x: ax, y: 0, z: az } }
  }
  const { position, tangent } = pose(ride.loop, next, ballRadius)
  const s = speed * dir
  return {
    kind: 'ride',
    ride: { ...ride, theta: next, speed },
    position,
    velocity: { x: tangent.x * s, y: tangent.y * s, z: tangent.z * s },
  }
}
