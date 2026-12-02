/**
 * Невидимый потолок над горками, приподнятыми тайлами и тайлами этажей: не даёт быстрому мячу
 * взмыть с гребня и улететь за трассу. Потолок односторонний и описан формулой, а не коллайдером:
 * он держит только мяч, который поднимается под ним снизу. Мяч, прилетевший сбоку выше низа
 * потолка (слетел с гребня спуска, выскочил с подъёма, пролетел цепочку горок), проходит свободно.
 * Боксом потолок был для такого мяча невидимой стеной (плейтест «Финала Египта»).
 */
import type { XYZ } from './ball-motion'
import { rotateY } from './course'

/** Потолок над тайлом: прямоугольник в плане (центр, поворот, полуразмеры) и высота низа. */
export interface PlacedCeiling {
  x: number
  z: number
  yaw: number
  halfX: number
  halfZ: number
  /** Высота низа потолка, мир. */
  y: number
}

/** Запас: мяч, касающийся потолка, остаётся под ним. */
const TOUCH = 0.005

/** Поверхность потолка: как у пола (поверхность газона), отскок и трение с мячом. */
export interface CeilingSurface {
  restitution: number
  friction: number
}

/** Удар о потолок снизу: вертикальная скорость отражается с отскоком, трение гасит скорость вдоль. */
function bounce(v: XYZ, surface: CeilingSurface): XYZ {
  const up = Math.max(0, v.y)
  const along = Math.hypot(v.x, v.z)
  const k =
    along > 0 ? Math.max(0, along - surface.friction * (1 + surface.restitution) * up) / along : 0
  return { x: v.x * k, y: Math.min(v.y, -surface.restitution * up), z: v.z * k }
}

function under(c: PlacedCeiling, p: XYZ): boolean {
  const [lx, , lz] = rotateY([p.x - c.x, 0, p.z - c.z], -c.yaw)
  return Math.abs(lx) <= c.halfX && Math.abs(lz) <= c.halfZ
}

/**
 * Скорость мяча перед шагом физики с учётом потолков: если за шаг верх мяча поднялся бы выше
 * низа потолка, подъём урезается до потолка, а мяч, уже касающийся его, ударяется о потолок
 * (отскок вниз, трение). null — потолок мяч не держит.
 */
export function capCeiling(
  ceilings: readonly PlacedCeiling[],
  p: XYZ,
  v: XYZ,
  radius: number,
  dt: number,
  surface: CeilingSurface,
): XYZ | null {
  if (v.y <= 0) return null
  const top = p.y + radius
  const next = { x: p.x + v.x * dt, y: p.y, z: p.z + v.z * dt }
  for (const c of ceilings) {
    if (!under(c, p)) continue
    // Мяч выше низа потолка — прилетел сбоку или сверху: этот потолок его не держит.
    if (top > c.y + TOUCH) continue
    if (top + v.y * dt <= c.y) continue
    // За шаг мяч уйдёт из-под этого потолка (на стыке горок) — его держит уже соседний.
    if (!under(c, next)) continue
    // Касается — удар о потолок; ещё нет — подъём урезается до потолка, без удара: на подъёме
    // скорость вверх задаёт followRisingFloor, и ранний удар тормозил мяч и вдавливал его в склон.
    const gap = c.y - top
    if (gap <= TOUCH) return bounce(v, surface)
    return { x: v.x, y: gap / dt, z: v.z }
  }
  return null
}

/**
 * Поправка после шага физики: мяч был под потолком, а за шаг (отскок от бортика, толчок пола)
 * оказался выше его низа — возвращается под потолок и ударяется о него. null — поправка
 * не нужна. before — положение мяча перед шагом.
 */
export function pullUnderCeiling(
  ceilings: readonly PlacedCeiling[],
  before: XYZ,
  p: XYZ,
  v: XYZ,
  radius: number,
  surface: CeilingSurface,
): { position: XYZ; velocity: XYZ } | null {
  if (p.y <= before.y) return null
  for (const c of ceilings) {
    if (!under(c, p)) continue
    if (before.y + radius > c.y + TOUCH || p.y + radius <= c.y + TOUCH) continue
    return { position: { x: p.x, y: c.y - radius, z: p.z }, velocity: bounce(v, surface) }
  }
  return null
}
