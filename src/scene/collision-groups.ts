/**
 * Группы столкновений Rapier (InteractionGroups: членство в старших 16 битах, фильтр в младших).
 * Пол трассы — сетка, страховочные боксы, горки, пол и стакан лунки — в группе FLOOR: мяч с ним
 * сталкивается как обычно, а проверочный шар адаптивной CCD (ball-ccd.ts) его не видит.
 */
import type { SurfaceMaterial } from '../core/colliders'
import { isWallMaterial } from '../core/surface'

const FLOOR_BIT = 1 << 1
const DEFAULT_BIT = 1 << 0
const ALL = 0xffff

/** Обычные коллайдеры (бортики, препятствия): во всех группах, сталкиваются со всеми. */
export const DEFAULT_COLLISION_GROUPS = 0xffffffff

/** Коллайдеры пола: состоят только в группе FLOOR, сталкиваются со всеми. */
export const FLOOR_COLLISION_GROUPS = (FLOOR_BIT << 16) | ALL

/** Запрос проверочного шара CCD: видит всех, кто состоит в обычной группе, то есть всё, кроме пола. */
export const CCD_PROBE_GROUPS = (DEFAULT_BIT << 16) | DEFAULT_BIT

/** Запрос проверочного шара с группой FLOOR: ball-ccd.ts ищет пол под круто падающим мячом. */
export const CCD_LID_PROBE_GROUPS = (DEFAULT_BIT << 16) | FLOOR_BIT

/**
 * Группы коллайдера трассы по материалу: бортик — обычные, всё остальное (пол, горки, лунки) — FLOOR.
 * Всегда число: @react-three/rapier применяет свойство, если ключ есть в props, и
 * `collisionGroups={undefined}` обнуляет группы — коллайдер перестаёт сталкиваться с чем-либо
 * (так в игре пропали бортики, а тесты, где группы ставились явно, этого не заметили).
 * Используется и в Level.tsx, и в тестовых мирах.
 */
export function collisionGroupsFor(material: SurfaceMaterial | undefined): number {
  return isWallMaterial(material) ? DEFAULT_COLLISION_GROUPS : FLOOR_COLLISION_GROUPS
}

/**
 * Коллайдер пола (пол трассы и сетки пола сплайн-деталей): в группе FLOOR и не в обычной. Бортики
 * состоят во всех группах, FLOOR включая: проверка одного бита FLOOR считала полом и сетки бортиков,
 * и проверочный шар CCD их не видел — мяч проходил сквозь бортик горки.
 */
export const isFloorCollider = (c: { collisionGroups(): number }) => {
  const member = c.collisionGroups() >>> 16
  return (member & FLOOR_BIT) !== 0 && (member & DEFAULT_BIT) === 0
}
