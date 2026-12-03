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
 *
 * Мяч сохраняет траекторию: его смещение от середины полосы и скорость вбок при въезде остаются,
 * в петле он смещается вбок с этой скоростью и отскакивает от краёв дорожки (LOOP.laneHalf).
 * Раньше мяч при въезде переставлялся на середину полосы — заметный рывок.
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
  /** Наибольшее смещение центра мяча от середины дорожки в петле, м (до бортиков). */
  laneHalf: 0.33,
  /** Отскок от края дорожки в петле. */
  edgeRestitution: 0.5,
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
  /** Смещение мяча вбок (по x петли) от середины дорожки, м. */
  offset: number
  /** Скорость вбок (по x петли), м/с. */
  drift: number
}

export type LoopStep =
  | { kind: 'ride'; ride: LoopRide; position: XYZ; velocity: XYZ }
  | { kind: 'release'; position: XYZ; velocity: XYZ }

/** Положение центра мяча и касательная в петле при угле theta и смещении вбок offset (мир). */
function pose(loop: PlacedLoop, theta: number, ballRadius: number, offset = 0) {
  const r = LOOP.floorRadius - ballRadius
  // До начала дуги (θ < 0) и после её конца (θ > 2π) — прямая полоса по полу: мяч, пойманный
  // в зоне въезда раньше начала петли, ведётся с того места, где он есть, а не переставляется.
  const straight = theta < 0 ? theta : theta > Math.PI * 2 ? theta - Math.PI * 2 : null
  const arc = straight === null ? theta : theta < 0 ? 0 : Math.PI * 2
  const local: Vec3 =
    straight === null
      ? [
          (LOOP.shiftX * arc) / (Math.PI * 2) + offset,
          LOOP.centerY - r * Math.cos(arc),
          r * Math.sin(arc),
        ]
      : [(LOOP.shiftX * arc) / (Math.PI * 2) + offset, LOOP.centerY - r, r * straight]
  // Касательная: d/dθ, нормированная (смещение по x мало, учитываем ради точности).
  const t: Vec3 =
    straight === null
      ? [LOOP.shiftX / (Math.PI * 2), r * Math.sin(arc), r * Math.cos(arc)]
      : [0, 0, r]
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
    const [vx, , vz] = rotateY([v.x, v.y, v.z], -loop.yaw)
    const e = LOOP.entry
    // Мяч, сорвавшийся в петле и упавший на её пол, подхватывается снова — там, где коснулся пола,
    // со скоростью вдоль пола (удар поперёк гасится). Иначе он катился по сетке петли, а на ней
    // движок держит мяч рывками (плейтест: медленный мяч, не прошедший петлю, дёргался).
    const caught = catchOnLoopFloor(loop, lx, ly, lz, vx, v.y, vz, r, dt)
    if (caught) return caught
    // Подпрыгнувший мяч (отскок от бортика на скорости) тоже ведётся: иначе он влетал в петлю
    // по физике сетки и проваливался.
    if (ly > 0.063 + ballRadius + LOOP.entry.maxHop) continue
    // Скорость вдоль дуги — без боковой: та сохраняется отдельно (drift).
    const speed = Math.hypot(v.y, vz)
    const reach = Math.abs(vz) * dt * 1.5
    const ride = (theta: number, dir: 1 | -1) => makeRide(loop, theta, dir, speed, lx, vx)
    // Вход: полоса x = 0, перед петлёй (z ≤ 0), движется вперёд.
    if (Math.abs(lx) <= e.halfX && lz >= -e.zBack && lz <= e.zFront + reach && vz >= LOOP.minSpeed)
      return ride(lz / r, 1)
    // Выход задом наперёд: полоса x = shiftX, за петлёй (z ≥ 0), движется назад.
    if (
      Math.abs(lx - LOOP.shiftX) <= e.halfX &&
      lz <= e.zBack &&
      lz >= -e.zFront - reach &&
      vz <= -LOOP.minSpeed
    )
      return ride(Math.PI * 2 + lz / r, -1)
  }
  return null
}

/** Состояние ведения с углом theta: смещение вбок — от середины дорожки при этом угле. */
function makeRide(
  loop: PlacedLoop,
  theta: number,
  dir: 1 | -1,
  speed: number,
  lx: number,
  vx: number,
): LoopRide {
  const lane = (LOOP.shiftX * Math.min(Math.max(theta, 0), Math.PI * 2)) / (Math.PI * 2)
  const offset = Math.max(-LOOP.laneHalf, Math.min(LOOP.laneHalf, lx - lane))
  return { loop, theta, dir, speed, offset, drift: vx }
}

/** Края петли по углу, где мяч ловится на её полу: внизу у входа и выхода — зоны въезда. */
const CATCH_FROM = 0.35
/** Запас перехвата до окружности пола петли, м. */
const CATCH_GAP = 0.03

/**
 * Мяч летит внутри петли и коснулся её пола (центр на окружности, движется наружу, над дорожкой) —
 * ведение с этого места. Скорость — вдоль окружности, направление — по её знаку.
 */
function catchOnLoopFloor(
  loop: PlacedLoop,
  lx: number,
  ly: number,
  lz: number,
  vx: number,
  vy: number,
  vz: number,
  r: number,
  dt: number,
): LoopRide | null {
  const dy = ly - LOOP.centerY
  const d = Math.hypot(lz, dy)
  // Скорость наружу (в пол петли); где мяч будет через шаг — пол модели местами на 2 см ближе
  // к центру расчётной окружности, и физика ударяла мяч о сетку раньше перехвата.
  const outward = (vz * lz + vy * dy) / d
  if (d + Math.max(outward, 0) * dt < r - CATCH_GAP || d > r + 0.1) return null
  let theta = Math.atan2(lz, -dy)
  if (theta < 0) theta += Math.PI * 2
  if (theta < CATCH_FROM || theta > Math.PI * 2 - CATCH_FROM) return null
  const lane = (LOOP.shiftX * theta) / (Math.PI * 2)
  if (Math.abs(lx - lane) > LOOP.laneHalf + 0.1) return null
  // Наружу (в пол) — иначе мяч только что сорвался и летит внутрь петли.
  if (outward <= 0.1) return null
  const along = vz * Math.cos(theta) + vy * Math.sin(theta)
  return makeRide(loop, theta, along >= 0 ? 1 : -1, Math.abs(along), lx, vx)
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
  // Вбок мяч движется со своей скоростью и отскакивает от краёв дорожки.
  let offset = ride.offset + ride.drift * dt
  let drift = ride.drift
  if (Math.abs(offset) > LOOP.laneHalf) {
    offset = Math.sign(offset) * LOOP.laneHalf
    if (Math.sign(drift) === Math.sign(offset)) drift = -drift * LOOP.edgeRestitution
  }
  const [sideX, , sideZ] = rotateY([drift, 0, 0], ride.loop.yaw)
  // Касательная составляющая гравитации тормозит подъём и разгоняет спуск (с учётом направления).
  let speed = ride.speed - dir * gravity * Math.sin(theta) * dt - rollingDecel * dt
  // Остановился в нижней половине (пол держит и неподвижный мяч) — разворачивается и едет обратно
  // по той же дуге. Раньше он отпускался и скатывался по сетке петли рывками.
  if (speed <= 0 && Math.cos(theta) >= 0) {
    const back: LoopRide = { ...ride, dir: dir === 1 ? -1 : 1, speed: Math.max(-speed, 0) }
    const { position, tangent } = pose(ride.loop, theta, ballRadius, ride.offset)
    const s = back.speed * back.dir
    return {
      kind: 'ride',
      ride: { ...back, offset, drift },
      position,
      velocity: { x: tangent.x * s + sideX, y: tangent.y * s, z: tangent.z * s + sideZ },
    }
  }
  // Держит ли пол: прижимающая сила v²/r + g·cos θ ≥ 0.
  if (speed <= 0 || speed * speed < -gravity * r * Math.cos(theta)) {
    const { position, tangent } = pose(ride.loop, theta, ballRadius, offset)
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
    // На выезде — вдоль полосы, со своим смещением и скоростью вбок: составляющую касательной петли
    // вбок (смещение на соседнюю полосу) не добавляем — с ней мяч уходил к бортику и мимо въезда.
    // Отпускается там, где он сейчас; до конца дуги его довезёт шаг физики.
    const { position } = pose(ride.loop, theta, ballRadius, ride.offset)
    const [ax, , az] = rotateY([0, 0, Math.max(speed, 0) * dir], ride.loop.yaw)
    return { kind: 'release', position, velocity: { x: ax + sideX, y: 0, z: az + sideZ } }
  }
  // Мяч ставится в текущую точку дуги со скоростью по касательной, дальше его сдвигает шаг физики —
  // к следующей точке. Раньше он ставился сразу в следующую точку, и шаг физики сдвигал его ещё раз:
  // на въезде мяч прыгал вперёд на длину шага (плейтест).
  const { position, tangent } = pose(ride.loop, theta, ballRadius, ride.offset)
  const s = speed * dir
  return {
    kind: 'ride',
    ride: { ...ride, theta: next, speed, offset, drift },
    position,
    velocity: { x: tangent.x * s + sideX, y: tangent.y * s, z: tangent.z * s + sideZ },
  }
}
