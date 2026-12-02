/**
 * Бустер (F-32, architecture §6 «Элементы трасс»): чистая логика без React/three.
 *
 * Пока мяч в зоне бустера, каждый шаг физики скорость вдоль направления бустера доводится
 * до targetSpeed, но не выше: быстрый мяч бустер не тормозит, а сколько шагов мяч пробыл
 * в зоне, на итог не влияет — на выходе скорость вдоль направления равна targetSpeed.
 */
import type { XYZ } from './ball-motion'
import type { Box, CourseTileDef, PlacedTile } from './course'
import {
  cellCenter,
  degToRad,
  FLOOR_TOP,
  rotateY,
  tileAtCell,
  tileDefOf,
  TILE_SIZE,
} from './course'
import type { Booster } from './elements/booster'
import type { Level } from './level-schema'
import type { Rotation, Vec3 } from './math'

/** Ширина зоны поперёк направления: дорожка между бортиками Kenney. */
export const BOOSTER_WIDTH = 0.8
/** Высота зоны над полом: мяч в прыжке над бустером не разгоняется. */
export const BOOSTER_HEIGHT = 0.2

/** Единичный горизонтальный вектор направления бустера: dir = 0 → +z, 90 → +x (как rot тайлов). */
export function boosterDirection(dir: Rotation): Vec3 {
  return rotateY([0, 0, 1], degToRad(dir))
}

export interface BoostResult {
  linvel: XYZ
  angvel: XYZ
  /** Скорость изменилась на этом шаге. */
  boosted: boolean
}

/**
 * Разовый толчок при въезде в бустер, м/с вдоль стрелок. Без него мяч быстрее target проходил
 * бустер без изменений — выглядело так, будто бустер не работает.
 */
export const BOOSTER_KICK = 2

/**
 * Новая скорость мяча на шаге в зоне бустера. Компонента вдоль dir (горизонтальная) становится
 * не меньше target; на шаге въезда (kick > 0) к ней ещё прибавляется kick. Остальные компоненты
 * не меняются. Угловая скорость получает прибавку для качения без проскальзывания (ω = ŷ × v / r),
 * чтобы трение о пол не съедало разгон.
 */
export function boostVelocity(
  linvel: XYZ,
  angvel: XYZ,
  dir: Vec3,
  target: number,
  radius: number,
  kick = 0,
): BoostResult {
  const along = linvel.x * dir[0] + linvel.z * dir[2]
  const dv = Math.max(target, along + kick) - along
  if (dv <= 0) return { linvel, angvel, boosted: false }
  const dx = dv * dir[0]
  const dz = dv * dir[2]
  return {
    linvel: { x: linvel.x + dx, y: linvel.y, z: linvel.z + dz },
    angvel: { x: angvel.x + dz / radius, y: angvel.y, z: angvel.z - dx / radius },
    boosted: true,
  }
}

/** Зона бустера: бокс над полом клетки в мировых координатах (сенсор). */
export function boosterZone(element: Booster, tiles: readonly PlacedTile[]): Box {
  const [x, , z] = cellCenter(element.cell)
  const tile = tileAtCell(tiles, element.cell, element.level)
  const floor = (tile?.position[1] ?? 0) + FLOOR_TOP
  const across = element.dir === 0 || element.dir === 180
  return {
    shape: 'box',
    size: across
      ? [BOOSTER_WIDTH, BOOSTER_HEIGHT, TILE_SIZE]
      : [TILE_SIZE, BOOSTER_HEIGHT, BOOSTER_WIDTH],
    position: [x, floor + BOOSTER_HEIGHT / 2, z],
  }
}

/**
 * Мяч касается зоны: шар радиуса radius пересекает бокс. Так же срабатывает сенсор-бокс
 * в Rapier, поэтому тесты физики в node ведут себя как игра.
 */
export function inBoosterZone(zone: Box, [x, y, z]: Vec3, radius = 0): boolean {
  const d = (p: number, c: number, size: number) => Math.max(Math.abs(p - c) - size / 2, 0)
  const [cx, cy, cz] = zone.position
  const [sx, sy, sz] = zone.size
  return Math.hypot(d(x, cx, sx), d(y, cy, sy), d(z, cz, sz)) <= radius
}

/**
 * Проверка бустеров уровня (для levels-тестов): бустер стоит на ровном полу тайла, не на старте,
 * не на лунке и не на горке; в клетке один бустер. Возвращает список ошибок.
 */
export function validateBoosters(
  level: Level,
  catalog: Readonly<Record<string, CourseTileDef>>,
): string[] {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const e of level.elements) {
    if (e.kind !== 'booster') continue
    const k = e.cell.join(',')
    const where = `бустер [${k}]`
    if (seen.has(k)) errors.push(`${where}: второй бустер в той же клетке`)
    seen.add(k)
    const tile = level.tiles.find((t) => t.cell[0] === e.cell[0] && t.cell[1] === e.cell[1])
    const def = tile && tileDefOf(catalog, tile.type)
    if (!def) {
      errors.push(`${where}: нет тайла`)
      continue
    }
    if (def.floor === 'none') errors.push(`${where}: у тайла нет пола`)
    if (def.hole) errors.push(`${where}: на лунке`)
    if (def.slope) errors.push(`${where}: на горке`)
    if (level.start.cell[0] === e.cell[0] && level.start.cell[1] === e.cell[1]) {
      errors.push(`${where}: на старте`)
    }
  }
  return errors
}
