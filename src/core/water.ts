/**
 * Вода (F-30): геометрия зоны и проверка уровня. Чистый TS, без React/three.
 *
 * Зона — прямоугольник клеток from–to включительно. Поверхность воды ниже верха пола тайлов, поэтому
 * мяч, катящийся по полу рядом с водой, её не касается. Сенсор тянется от поверхности до глубины ниже
 * KILL_Y: мяч, упавший в воду с любой высоты и на любой скорости, пересечёт его раньше, чем
 * сработает аут.
 */
import type { TileDef } from './colliders'
import { KILL_Y, parseTileType, TILE_SIZE, tileCells, type Box } from './course'
import type { Water } from './elements/water'
import type { Level } from './level-schema'
import type { Cell, Vec3 } from './math'

/** Высота поверхности воды: между основанием тайла (0) и верхом пола (FLOOR_TOP). */
export const WATER_SURFACE_Y = 0.025
/** Глубина визуального бассейна под поверхностью, м. */
export const WATER_VISUAL_DEPTH = 0.35
/** Низ сенсора: ниже плоскости аута, чтобы вода всегда срабатывала раньше. */
export const WATER_SENSOR_BOTTOM = KILL_Y - 1
/** Самая большая разумная зона воды в клетках. */
export const WATER_MAX_CELLS = 100
/** Насколько клеток вода может выходить за прямоугольник тайлов трассы. */
export const WATER_MAX_MARGIN = 2

export interface WaterRect {
  /** Клетки, включительно. */
  x0: number
  z0: number
  x1: number
  z1: number
}

/** Прямоугольник клеток с упорядоченными углами: from и to можно задавать в любом порядке. */
export function waterRect(water: Pick<Water, 'from' | 'to'>): WaterRect {
  const [ax, az] = water.from
  const [bx, bz] = water.to
  return {
    x0: Math.min(ax, bx),
    z0: Math.min(az, bz),
    x1: Math.max(ax, bx),
    z1: Math.max(az, bz),
  }
}

export function waterCells(water: Pick<Water, 'from' | 'to'>): Cell[] {
  const r = waterRect(water)
  const cells: Cell[] = []
  for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) cells.push([x, z])
  return cells
}

/** Границы зоны в мировых координатах по горизонтали. */
export function waterBounds(water: Pick<Water, 'from' | 'to'>) {
  const r = waterRect(water)
  const half = TILE_SIZE / 2
  return {
    minX: r.x0 * TILE_SIZE - half,
    maxX: r.x1 * TILE_SIZE + half,
    minZ: r.z0 * TILE_SIZE - half,
    maxZ: r.z1 * TILE_SIZE + half,
  }
}

/** Сенсор воды в мировых координатах: от поверхности до WATER_SENSOR_BOTTOM. */
export function waterSensor(water: Pick<Water, 'from' | 'to'>): Box {
  const b = waterBounds(water)
  return {
    shape: 'box',
    size: [b.maxX - b.minX, WATER_SURFACE_Y - WATER_SENSOR_BOTTOM, b.maxZ - b.minZ],
    position: [
      (b.minX + b.maxX) / 2,
      (WATER_SURFACE_Y + WATER_SENSOR_BOTTOM) / 2,
      (b.minZ + b.maxZ) / 2,
    ],
  }
}

/**
 * Мяч касается воды: центр над зоной, низ мяча ниже поверхности. То же условие, что у сенсора.
 */
export function isBallInWater(
  water: Pick<Water, 'from' | 'to'>,
  position: Vec3,
  ballRadius: number,
): boolean {
  return ballPathHitsWater(water, position, position, ballRadius)
}

/**
 * Центр мяча за шаг физики прошёл от from до to: касался ли он воды по дороге. Проверка каждым
 * шагом — страховка к сенсору: на 25 м/с мяч проходит за шаг 0,4 м и мог бы проскочить угол зоны.
 * Объём проверки: прямоугольник зоны × высоты от WATER_SENSOR_BOTTOM до поверхности + радиус.
 */
export function ballPathHitsWater(
  water: Pick<Water, 'from' | 'to'>,
  from: Vec3,
  to: Vec3,
  ballRadius: number,
): boolean {
  const b = waterBounds(water)
  const min = [b.minX, WATER_SENSOR_BOTTOM, b.minZ]
  const max = [b.maxX, WATER_SURFACE_Y + ballRadius, b.maxZ]
  // Пересечение отрезка с боксом методом слоёв.
  let t0 = 0
  let t1 = 1
  for (let i = 0; i < 3; i++) {
    const a = from[i]!
    const d = to[i]! - a
    if (Math.abs(d) < 1e-12) {
      if (a < min[i]! || a > max[i]!) return false
      continue
    }
    let ta = (min[i]! - a) / d
    let tb = (max[i]! - a) / d
    if (ta > tb) [ta, tb] = [tb, ta]
    t0 = Math.max(t0, ta)
    t1 = Math.min(t1, tb)
    if (t0 > t1) return false
  }
  return true
}

/**
 * Проверка воды уровня. Возвращает список проблем, пустой — всё в порядке.
 * Вода не перекрывает старт и лунки, не лежит под тайлами с полом (мяч на таком полу воду
 * не увидит, а игрок увидит воду сквозь пол только там, где пола нет), невелика и не уходит
 * далеко от трассы.
 */
export function validateWater(
  level: Pick<Level, 'id' | 'start' | 'tiles' | 'elements'>,
  catalog: Readonly<Record<string, TileDef & { size?: 2 }>>,
): string[] {
  const problems: string[] = []
  // Тайл 2×2 занимает четыре клетки: вода не должна лечь ни под одну.
  const tileAt = new Map(
    level.tiles.flatMap((t) =>
      tileCells(t.cell, catalog[parseTileType(t.type).base]?.size ?? 1).map(
        ([x, z]): [string, typeof t] => [`${x},${z}`, t],
      ),
    ),
  )
  const xs = level.tiles.map((t) => t.cell[0])
  const zs = level.tiles.map((t) => t.cell[1])
  const m = WATER_MAX_MARGIN
  const limits = {
    x0: Math.min(...xs) - m,
    x1: Math.max(...xs) + m,
    z0: Math.min(...zs) - m,
    z1: Math.max(...zs) + m,
  }
  const startKey = `${level.start.cell[0]},${level.start.cell[1]}`

  level.elements.forEach((element, i) => {
    if (element.kind !== 'water') return
    const name = `${level.id}: вода #${i}`
    const r = waterRect(element)
    const cells = waterCells(element)
    if (cells.length > WATER_MAX_CELLS) {
      problems.push(`${name}: ${cells.length} клеток, больше ${WATER_MAX_CELLS}`)
    }
    if (r.x0 < limits.x0 || r.x1 > limits.x1 || r.z0 < limits.z0 || r.z1 > limits.z1) {
      problems.push(`${name}: выходит больше чем на ${m} клетки за пределы трассы`)
    }
    for (const [x, z] of cells) {
      const k = `${x},${z}`
      if (k === startKey) problems.push(`${name}: перекрывает старт [${k}]`)
      const tile = tileAt.get(k)
      if (!tile) continue
      const def = catalog[parseTileType(tile.type).base]
      if (def?.hole) problems.push(`${name}: перекрывает лунку [${k}]`)
      else if ((def?.floor ?? 'full') === 'full') {
        problems.push(`${name}: под тайлом с полом «${tile.type}» [${k}]`)
      }
    }
  })
  return problems
}

const cellKey = (x: number, z: number) => `${x},${z}`

/**
 * Клетки, где рисуется вода уровня: все клетки зон воды и клетки тайлов с неполным полом
 * (`partialFloor`), которые граничат с водой стороной. По диагонали — нет: вода, касающаяся клетки
 * углом, с ней не соединяется, а под лункой у края мостика появлялся кусок бассейна с торчащими краями
 * (плейтест, «Портал»). Только для отрисовки: сенсоры и проверки по-прежнему по зонам из JSON.
 */
export function waterVisualCells(
  waters: readonly Pick<Water, 'from' | 'to'>[],
  tiles: readonly { cell: Cell; partialFloor: boolean }[],
): Cell[] {
  const set = new Map<string, Cell>()
  for (const w of waters) for (const c of waterCells(w)) set.set(cellKey(c[0], c[1]), c)
  const isWater = (x: number, z: number) => set.has(cellKey(x, z))
  const extra: Cell[] = []
  for (const t of tiles) {
    if (!t.partialFloor) continue
    const [x, z] = t.cell
    let near = false
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      if (isWater(x + dx, z + dz)) near = true
    if (near) extra.push(t.cell)
  }
  for (const c of extra) set.set(cellKey(c[0], c[1]), c)
  return [...set.values()]
}

/** Стороны клеток на внешней границе набора: там у толщи воды боковая стенка. */
export function waterOuterEdges(cells: readonly Cell[]): {
  cell: Cell
  side: 'x+' | 'x-' | 'z+' | 'z-'
}[] {
  const set = new Set(cells.map(([x, z]) => cellKey(x, z)))
  const out: { cell: Cell; side: 'x+' | 'x-' | 'z+' | 'z-' }[] = []
  for (const c of cells) {
    const [x, z] = c
    if (!set.has(cellKey(x + 1, z))) out.push({ cell: c, side: 'x+' })
    if (!set.has(cellKey(x - 1, z))) out.push({ cell: c, side: 'x-' })
    if (!set.has(cellKey(x, z + 1))) out.push({ cell: c, side: 'z+' })
    if (!set.has(cellKey(x, z - 1))) out.push({ cell: c, side: 'z-' })
  }
  return out
}
