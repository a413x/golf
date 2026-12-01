/**
 * Группы столкновений Rapier (InteractionGroups: членство в старших 16 битах, фильтр в младших).
 * Пол трассы — сетка, страховочные боксы, горки, пол и стакан лунки — в группе FLOOR: мяч с ним
 * сталкивается как обычно, а проверочный шар адаптивной CCD (ball-ccd.ts) его не видит — кроме
 * потолков над горкой, когда мяч летит вверх.
 */
const FLOOR_BIT = 1 << 1
const DEFAULT_BIT = 1 << 0
const ALL = 0xffff

/** Обычные коллайдеры (бортики, препятствия): во всех группах, сталкиваются со всеми. */
export const DEFAULT_COLLISION_GROUPS = 0xffffffff

/** Коллайдеры пола: состоят только в группе FLOOR, сталкиваются со всеми. */
export const FLOOR_COLLISION_GROUPS = (FLOOR_BIT << 16) | ALL

/** Запрос проверочного шара CCD: видит всех, кто состоит в обычной группе, то есть всё, кроме пола. */
export const CCD_PROBE_GROUPS = (DEFAULT_BIT << 16) | DEFAULT_BIT

/**
 * Второй запрос проверочного шара — только группа FLOOR: из неё ball-ccd.ts берёт невидимые
 * потолки над горкой и площадкой (коллайдеры выше мяча), когда мяч летит вверх.
 */
export const CCD_LID_PROBE_GROUPS = (DEFAULT_BIT << 16) | FLOOR_BIT

/**
 * Группы коллайдера трассы по материалу: бортик — обычные, всё остальное (пол, горки, лунки) — FLOOR.
 * Всегда число: @react-three/rapier применяет свойство, если ключ есть в props, и
 * `collisionGroups={undefined}` обнуляет группы — коллайдер перестаёт сталкиваться с чем-либо
 * (так в игре пропали бортики, а тесты, где группы ставились явно, этого не заметили).
 * Используется и в Level.tsx, и в тестовых мирах.
 */
export function collisionGroupsFor(material: 'green' | 'wall' | undefined): number {
  return material === 'wall' ? DEFAULT_COLLISION_GROUPS : FLOOR_COLLISION_GROUPS
}

/** Коллайдер в группе FLOOR (пол трассы и сетки пола сплайн-деталей). */
export const isFloorCollider = (c: { collisionGroups(): number }) =>
  ((c.collisionGroups() >>> 16) & FLOOR_BIT) !== 0
