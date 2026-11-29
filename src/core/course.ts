/**
 * Сборка трассы уровня из тайлов: docs/architecture.md §6, §7. Чистый TS: результат рендерит
 * scene/Level.tsx, он же пригоден для headless-проверки физики.
 *
 * Координаты: клетка [x, z] → центр тайла (x·TILE_SIZE, 0, z·TILE_SIZE). Поворот тайла —
 * вокруг вертикали, как rotation.y в three (против часовой стрелки при взгляде сверху).
 */
import type { ColliderDef, TileDef } from './colliders'
import type { Level } from './level-schema'
import type { Cell, Rotation, Vec3 } from './math'

/** Размер клетки, м. Тайлы Kenney Minigolf Kit — 1×1. */
export const TILE_SIZE = 1
/** Верх пола тайлов Kenney над основанием тайла. */
export const FLOOR_TOP = 0.063
/** Толщина коллайдера пола: под полом нет ничего, кроме стаканов лунок. */
export const FLOOR_THICKNESS = 0.063

/** Лунка: проём в полу и стакан под ним (architecture §6, «Лунка»). */
export const HOLE = {
  /** Половина стороны квадратного проёма. Визуальная лунка Kenney — круг радиусом 0,067. */
  halfOpening: 0.065,
  /** Глубина стакана от верха пола. Глубже визуальной лунки: мяч прячется внутри. */
  depth: 0.16,
  wallThickness: 0.05,
} as const

/** Ниже этой высоты мяч считается вылетевшим за трассу. */
export const KILL_Y = -1

export type Box = Extract<ColliderDef, { shape: 'box' }>

export interface PlacedTile {
  type: string
  cell: Cell
  /** Центр клетки на уровне основания тайла. */
  position: Vec3
  /** Поворот вокруг вертикали, рад. */
  yaw: number
  /** Коллайдеры в локальных координатах тайла (рендерятся внутри группы с position и yaw). */
  colliders: ColliderDef[]
}

export interface PlacedHole {
  /** Центр лунки на поверхности пола, мировые координаты. */
  position: Vec3
  /** Пол вокруг проёма и стакан, мировые координаты (лунка не поворачивается). */
  colliders: Box[]
  /** Сенсор внутри стакана. */
  sensor: Box
}

export interface Course {
  tiles: PlacedTile[]
  /** Объединённые полы в мировых координатах. */
  floors: Box[]
  holes: PlacedHole[]
  /** Центр мяча на старте при радиусе ballRadius. */
  start: Vec3
  /** Угол камеры по умолчанию: со стороны старта, взгляд на лунку. */
  cameraYaw: number
  bounds: { min: Vec3; max: Vec3 }
}

export const degToRad = (deg: number) => (deg * Math.PI) / 180

/** Поворот точки вокруг вертикали так же, как rotation.y в three. */
export function rotateY([x, y, z]: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const r = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v)
  return [r(x * c + z * s), y, r(-x * s + z * c)]
}

export function cellCenter([x, z]: Cell): Vec3 {
  return [x * TILE_SIZE, 0, z * TILE_SIZE]
}

const key = (x: number, z: number) => `${x},${z}`

/**
 * Жадное объединение клеток в прямоугольники: сначала тянем по x, потом по z.
 * Возвращает прямоугольники [x0, z0, x1, z1] включительно.
 */
export function mergeCells(cells: readonly Cell[]): [number, number, number, number][] {
  const free = new Set(cells.map(([x, z]) => key(x, z)))
  const sorted = [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  const rects: [number, number, number, number][] = []
  for (const [x0, z0] of sorted) {
    if (!free.has(key(x0, z0))) continue
    let x1 = x0
    while (free.has(key(x1 + 1, z0))) x1++
    let z1 = z0
    const rowFree = (z: number) => {
      for (let x = x0; x <= x1; x++) if (!free.has(key(x, z))) return false
      return true
    }
    while (rowFree(z1 + 1)) z1++
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) free.delete(key(x, z))
    rects.push([x0, z0, x1, z1])
  }
  return rects
}

function floorBox(x0: number, z0: number, x1: number, z1: number): Box {
  const half = TILE_SIZE / 2
  const minX = x0 * TILE_SIZE - half
  const maxX = x1 * TILE_SIZE + half
  const minZ = z0 * TILE_SIZE - half
  const maxZ = z1 * TILE_SIZE + half
  return {
    shape: 'box',
    size: [maxX - minX, FLOOR_THICKNESS, maxZ - minZ],
    position: [(minX + maxX) / 2, FLOOR_TOP - FLOOR_THICKNESS / 2, (minZ + maxZ) / 2],
    material: 'green',
  }
}

/** Пол клетки с квадратным проёмом вокруг center и стакан под ним. */
export function buildHole(cellPos: Vec3, center: Vec3): PlacedHole {
  const half = TILE_SIZE / 2
  const a = HOLE.halfOpening
  const [cx, , cz] = center
  const y = FLOOR_TOP - FLOOR_THICKNESS / 2
  const minX = cellPos[0] - half
  const maxX = cellPos[0] + half
  const minZ = cellPos[2] - half
  const maxZ = cellPos[2] + half
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): Box => ({
    shape: 'box',
    size: [x1 - x0, y1 - y0, z1 - z0],
    position: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    material: 'green',
  })
  const floorBottom = y - FLOOR_THICKNESS / 2
  const floor = [
    // Полосы во всю ширину клетки перед и за проёмом, и две вставки по бокам.
    box(minX, maxX, minZ, cz - a, floorBottom, FLOOR_TOP),
    box(minX, maxX, cz + a, maxZ, floorBottom, FLOOR_TOP),
    box(minX, cx - a, cz - a, cz + a, floorBottom, FLOOR_TOP),
    box(cx + a, maxX, cz - a, cz + a, floorBottom, FLOOR_TOP),
  ]
  const bottom = FLOOR_TOP - HOLE.depth
  const t = HOLE.wallThickness
  const cup = [
    box(cx - a - t, cx + a + t, cz - a - t, cz + a + t, bottom - t, bottom),
    box(cx - a - t, cx - a, cz - a, cz + a, bottom, floorBottom),
    box(cx + a, cx + a + t, cz - a, cz + a, bottom, floorBottom),
    box(cx - a - t, cx + a + t, cz - a - t, cz - a, bottom, floorBottom),
    box(cx - a - t, cx + a + t, cz + a, cz + a + t, bottom, floorBottom),
  ]
  // Сенсор — нижняя часть стакана: мяч в нём уже не выкатится.
  const sensor = box(cx - a, cx + a, cz - a, cz + a, bottom, FLOOR_TOP - HOLE.depth / 2)
  return { position: [cx, FLOOR_TOP, cz], colliders: [...floor, ...cup], sensor }
}

export class CourseError extends Error {}

/** Трасса уровня по каталогу тайлов. Бросает CourseError, если уровень нельзя собрать. */
export function buildCourse(
  level: Level,
  catalog: Readonly<Record<string, TileDef>>,
  ballRadius: number,
): Course {
  const tiles: PlacedTile[] = []
  const floorCells: Cell[] = []
  const holes: PlacedHole[] = []
  const occupied = new Set<string>()

  for (const tile of level.tiles) {
    const def = catalog[tile.type]
    if (!def) throw new CourseError(`${level.id}: неизвестный тайл «${tile.type}»`)
    const k = key(tile.cell[0], tile.cell[1])
    if (occupied.has(k)) throw new CourseError(`${level.id}: два тайла в клетке [${k}]`)
    occupied.add(k)

    const position = cellCenter(tile.cell)
    const yaw = degToRad(tile.rot as Rotation)
    tiles.push({ type: tile.type, cell: tile.cell, position, yaw, colliders: def.colliders })

    if (def.hole) {
      const local = rotateY(def.hole.position, yaw)
      holes.push(buildHole(position, [position[0] + local[0], 0, position[2] + local[2]]))
    } else if ((def.floor ?? 'full') === 'full') {
      floorCells.push(tile.cell)
    }
  }

  if (holes.length === 0) throw new CourseError(`${level.id}: на уровне нет лунки`)
  if (!occupied.has(key(level.start.cell[0], level.start.cell[1]))) {
    throw new CourseError(`${level.id}: старт вне трассы`)
  }

  const startCenter = cellCenter(level.start.cell)
  const start: Vec3 = [startCenter[0], FLOOR_TOP + level.start.height + ballRadius, startCenter[2]]

  // Камера за мячом: смещение от лунки к старту (FollowCamera ставит камеру в target + (sin, cos)).
  const hole = holes[0]!.position
  const cameraYaw =
    level.camera?.yaw !== undefined
      ? degToRad(level.camera.yaw)
      : Math.atan2(start[0] - hole[0], start[2] - hole[2])

  const xs = level.tiles.map((t) => t.cell[0] * TILE_SIZE)
  const zs = level.tiles.map((t) => t.cell[1] * TILE_SIZE)
  const half = TILE_SIZE / 2
  const bounds = {
    min: [Math.min(...xs) - half, 0, Math.min(...zs) - half] as Vec3,
    max: [Math.max(...xs) + half, FLOOR_TOP, Math.max(...zs) + half] as Vec3,
  }

  return {
    tiles,
    floors: mergeCells(floorCells).map((r) => floorBox(...r)),
    holes,
    start,
    cameraYaw,
    bounds,
  }
}
