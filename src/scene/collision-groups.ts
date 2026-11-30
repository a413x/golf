/**
 * Группы столкновений Rapier (InteractionGroups: членство в старших 16 битах, фильтр в младших).
 * Пол трассы — сетка, страховочные боксы, горки, пол и стакан лунки — в группе FLOOR: мяч с ним
 * сталкивается как обычно, а проверочный шар адаптивной CCD (ball-ccd.ts) его не видит.
 */
const FLOOR_BIT = 1 << 1
const DEFAULT_BIT = 1 << 0
const ALL = 0xffff

/** Коллайдеры пола: состоят только в группе FLOOR, сталкиваются со всеми. */
export const FLOOR_COLLISION_GROUPS = (FLOOR_BIT << 16) | ALL

/** Запрос проверочного шара CCD: видит всех, кто состоит в обычной группе, то есть всё, кроме пола. */
export const CCD_PROBE_GROUPS = (DEFAULT_BIT << 16) | DEFAULT_BIT
