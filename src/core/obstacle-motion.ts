/**
 * Поза движущегося препятствия от времени уровня (F-31, F-34): чистая функция, без three и Rapier.
 * Одинаковое время → одинаковая поза, поэтому поведение повторяется и проверяется тестами.
 *
 * Система координат элемента — как у тайла (course.ts): начало в центре клетки на уровне основания
 * тайла, поворот `rot` вокруг вертикали как rotation.y в three. Ось вращения и смещение pingpong
 * заданы в этой локальной системе, до поворота `rot`.
 */
import type { Motion } from './elements/obstacle'
import { degToRad, rotateY, TILE_SIZE } from './course'
import type { Cell, Rotation, Vec3 } from './math'

/** Кватернион [x, y, z, w]. */
export type Quat = readonly [x: number, y: number, z: number, w: number]

export const IDENTITY: Quat = [0, 0, 0, 1]

export interface Pose {
  position: Vec3
  rotation: Quat
}

/** Дробная часть, всегда в [0, 1), в том числе для отрицательных чисел. */
export function frac(v: number): number {
  return v - Math.floor(v)
}

/** Доля цикла 0..1 в момент t с учётом фазы. */
export function cycle(t: number, period: number, phase: number): number {
  return frac(t / period + phase)
}

/** Кривая pingpong: 0 → 1 → 0 за цикл. sine — плавные развороты на краях. */
export function pingpong(u: number, easing: 'linear' | 'sine'): number {
  if (easing === 'sine') return (1 - Math.cos(2 * Math.PI * u)) / 2
  return u < 0.5 ? 2 * u : 2 - 2 * u
}

export function axisAngle(axis: 'x' | 'y' | 'z', angle: number): Quat {
  const s = Math.sin(angle / 2)
  const c = Math.cos(angle / 2)
  if (axis === 'x') return [s, 0, 0, c]
  if (axis === 'y') return [0, s, 0, c]
  return [0, 0, s, c]
}

/** Произведение кватернионов a·b: сначала поворот b, потом a. */
export function mulQuat([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

/** Поворот вектора кватернионом. */
export function rotateVec(q: Quat, [x, y, z]: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q
  // v' = v + 2w(q×v) + 2q×(q×v)
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ]
}

/**
 * Движение в локальной системе элемента в момент t (секунды времени уровня).
 * rotate: полный оборот за period, против часовой стрелки, если смотреть с конца оси.
 * pingpong: из исходного положения к `offset` (в клетках) и обратно за period.
 */
export function motionAt(motion: Motion, t: number): Pose {
  const u = cycle(t, motion.period, motion.phase)
  if (motion.type === 'rotate') {
    return { position: [0, 0, 0], rotation: axisAngle(motion.axis, 2 * Math.PI * u) }
  }
  const s = pingpong(u, motion.easing) * TILE_SIZE
  const [ox, oy, oz] = motion.offset
  return { position: [ox * s, oy * s, oz * s], rotation: IDENTITY }
}

/**
 * Мировая поза подвижной части препятствия в момент t.
 * pivot — точка подвижной части в системе элемента, вокруг которой идёт вращение (ось мельницы).
 */
export function obstaclePose(
  element: { cell: Cell; rot: Rotation; motion: Motion },
  pivot: Vec3,
  t: number,
): Pose {
  const yaw = degToRad(element.rot)
  const yawQ = axisAngle('y', yaw)
  const local = motionAt(element.motion, t)
  const p = rotateY(
    [pivot[0] + local.position[0], pivot[1] + local.position[1], pivot[2] + local.position[2]],
    yaw,
  )
  const [cx, cz] = element.cell
  return {
    position: [cx * TILE_SIZE + p[0], p[1], cz * TILE_SIZE + p[2]],
    rotation: mulQuat(yawQ, local.rotation),
  }
}
