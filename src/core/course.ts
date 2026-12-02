/**
 * Сборка трассы уровня из тайлов: docs/architecture.md §6, §7. Чистый TS: результат рендерит
 * scene/Level.tsx, он же пригоден для headless-проверки физики.
 *
 * Координаты: клетка [x, z] → центр тайла (x·TILE_SIZE, 0, z·TILE_SIZE). Поворот тайла —
 * вокруг вертикали, как rotation.y в three (против часовой стрелки при взгляде сверху).
 */
import type { PlacedBarrel } from './barrel'
import type { PlacedCeiling } from './ceiling'
import type { PlacedLoop } from './loop'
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

/**
 * Боксы пола опущены на эту величину под сплошную треугольную сетку пола (floorMesh):
 * катится мяч по сетке, а боксы — страховка от провала. На стыках боксов мяч цеплялся
 * за внутренние рёбра и подпрыгивал; у сетки внутренние рёбра исправляет Rapier.
 * Опущены заметно: на скорости мяч проседает в сетку на несколько миллиметров.
 */
export const FLOOR_SINK = 0.02

/** Ниже этой высоты мяч считается вылетевшим за трассу. */
export const KILL_Y = -1

export type Box = Extract<ColliderDef, { shape: 'box' }>

/** Точка профиля горки: [z, подъём пола над FLOOR_TOP] в локальных координатах тайла. */
export type SlopePoint = readonly [z: number, rise: number]

/**
 * Тайл каталога для сборки трассы: контракт TileDef плюс рельеф. Поля рельефа читает только
 * эта сборка, поэтому контракт не меняется: каталог без них — обычный набор TileDef.
 */
export interface CourseTileDef extends TileDef {
  /**
   * Подъём тайла над землёй, м: основание, пол, бортики и лунка выше на эту величину
   * (приподнятые тайлы стоят на опорах). По умолчанию 0.
   */
  elevation?: number
  /**
   * Невидимый потолок над тайлом (core/ceiling.ts): высота его низа над основанием тайла, м.
   * Держит только мяч, поднимающийся под ним снизу.
   */
  lid?: number
  /**
   * Горка: пол поднимается вдоль локальной z по профилю (точки по возрастанию z от −0,5 до 0,5,
   * подъём на краях — 0 и высота горки). Пол горки входит в общую сетку floorMesh,
   * поэтому стыки с ровными соседями без ступенек. С hole и floor: 'none' не сочетается.
   */
  slope?: readonly SlopePoint[]
  /**
   * Пол модели закрывает клетку не целиком (срезанный угол, скруглённый торец). Если такой тайл
   * граничит с водой, вода рисуется и под ним — в вырезах модели видна вода, а не пустота.
   */
  partialFloor?: boolean
  /**
   * Проём в полу по центру клетки (Kenney `gap`): полуразмеры по локальным x и z, до поворота.
   * Под проёмом пустота — мяч проваливается ниже KILL_Y (аут). Пол вокруг — в общей сетке,
   * под ним боксы-страховка, как у лунки.
   */
  opening?: { halfX: number; halfZ: number }
  /**
   * Круглый горб посередине клетки (Kenney `bump`): радиальный профиль `[r, подъём]` по возрастанию r,
   * подъём на последнем радиусе — 0. Дальше до краёв клетки ровный пол.
   */
  dome?: readonly SlopePoint[]
  /**
   * Тайл на 2×2 клетки (большие повороты Kenney): занимает клетку `cell` и соседние по +x и +z,
   * модель стоит в центре блока. Пол — ровный во всех четырёх клетках.
   */
  size?: 2
  /**
   * Бокс в локальных координатах тайла: пока центр мяча внутри, модель полупрозрачна (тоннели,
   * замок — мяч под ними не виден). Только для отрисовки.
   */
  seeThrough?: { min: Vec3; max: Vec3 }
  /**
   * Какая часть модели становится прозрачной: треугольники модели, центр которых в этом боксе
   * (локальные координаты тайла). Пол и бортики остаются непрозрачными. Без него — вся модель.
   */
  fadePart?: { min: Vec3; max: Vec3 }
  /**
   * «Сплайн»-деталь Kenney (петля, изгибы, бугры): пол не по сетке клеток, коллайдеры — треугольники
   * самой модели (scripts/gen-track-meshes.py). Начало модели — середина торца на входе (край клетки
   * `cell` со стороны −z до поворота), дорожка идёт вдоль +z. footprint — клетки на уровне пола
   * относительно `cell`.
   */
  /**
   * Дополнительная деталь поверх модели тайла: треугольники другой модели Kenney, центр которых
   * в боксе clip (координаты той модели), — так ромб из `obstacle-diamond` ставится на развилку.
   * Только для отрисовки, коллайдеры — в colliders тайла.
   */
  decor?: { model: string; clip: { min: Vec3; max: Vec3 } }
  /**
   * «Бочка»: дорожка закручена вокруг своей оси (core/barrel.ts) — длина вдоль +z, м, число оборотов,
   * высота оси над основанием. Пол и бортики — формулой, мяч катится по физике.
   */
  barrel?: { length: number; turns: number; axisY: number }
  /**
   * Модель из нескольких деталей вместо `model`: каждая — модель Kenney со сдвигом по z, поворотом
   * вокруг оси z (градусы) и масштабом по z. Только для отрисовки.
   */
  pieces?: readonly { model: string; z: number; rollDeg: number; scaleZ: number }[]
  /** Петля: мяч ведётся по её окружности (core/loop.ts). Только у тайла `loop`. */
  loop?: boolean
  track?: {
    /** Треугольники пола, по 9 чисел, координаты модели. */
    floor: readonly number[]
    /** Треугольники бортиков. */
    walls: readonly number[]
    footprint: readonly (readonly [number, number])[]
  }
}

/** Клетки, которые занимает тайл: одна или блок 2×2 от `cell` в сторону +x и +z. */
export function tileCells(cell: Cell, size: 1 | 2 = 1): Cell[] {
  if (size === 1) return [cell]
  const [x, z] = cell
  return [
    [x, z],
    [x + 1, z],
    [x, z + 1],
    [x + 1, z + 1],
  ]
}

export interface PlacedTile {
  type: string
  cell: Cell
  /** Этаж: подъём тайла в шагах LEVEL_STEP (суффикс `@этаж` в типе и подъём тайла каталога). */
  level: number
  /** Центр клетки на уровне основания тайла (y — подъём тайла, elevation). */
  position: Vec3
  /** Поворот вокруг вертикали, рад. */
  yaw: number
  /**
   * Коллайдеры в локальных координатах тайла (рендерятся внутри группы с position и yaw).
   * У горки сюда же добавлены наклонные боксы-страховка под её полом.
   */
  colliders: ColliderDef[]
  /** Профиль пола горки, если тайл — горка. */
  slope?: readonly SlopePoint[]
  /** Проём в полу (тайл `gap`): полуразмеры по мировым x и z, уже с учётом поворота. */
  opening?: { halfX: number; halfZ: number }
  /** Радиальный профиль горба (тайл `bump`). */
  dome?: readonly SlopePoint[]
  /** Все клетки тайла (у тайлов 2×2 — четыре); у обычных — только `cell`. */
  covers: Cell[]
  /** Сплайн-деталь: высоты пола в клетке нет (пол может быть в несколько ярусов, как у петли). */
  track?: boolean
}

export interface PlacedHole {
  /** Центр лунки на поверхности пола, мировые координаты (y — верх пола клетки). */
  position: Vec3
  /** Пол вокруг проёма и стакан, мировые координаты (лунка не поворачивается). */
  colliders: Box[]
  /** Сенсор внутри стакана. */
  sensor: Box
}

/** Треугольная сетка: вершины x, y, z подряд и индексы треугольников. */
export interface TriMesh {
  vertices: number[]
  indices: number[]
}

export interface Course {
  tiles: PlacedTile[]
  /** Объединённые полы в мировых координатах (страховка под floorMesh). */
  floors: Box[]
  /**
   * Поверхность пола всей трассы одной сеткой с общими вершинами, включая клетки лунок
   * с проёмом. В Rapier — trimesh с флагом FIX_INTERNAL_EDGES.
   */
  floorMesh: TriMesh
  /**
   * Сплайн-детали: треугольники пола и бортиков всех таких тайлов в мировых координатах (по 9 чисел).
   * В Rapier — две отдельные сетки: пол (поверхность газона, группа FLOOR) и бортики (поверхность
   * бортиков, обычная группа, видны проверке CCD).
   */
  trackFloor: number[]
  trackWalls: number[]
  /** Бочки трассы (core/barrel.ts). */
  barrels: PlacedBarrel[]
  /** Невидимые потолки над тайлами (core/ceiling.ts). */
  ceilings: PlacedCeiling[]
  /** Петли трассы: начало модели и поворот (core/loop.ts). */
  loops: PlacedLoop[]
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

function floorBox(x0: number, z0: number, x1: number, z1: number, elevation = 0): Box {
  const half = TILE_SIZE / 2
  const minX = x0 * TILE_SIZE - half
  const maxX = x1 * TILE_SIZE + half
  const minZ = z0 * TILE_SIZE - half
  const maxZ = z1 * TILE_SIZE + half
  return {
    shape: 'box',
    size: [maxX - minX, FLOOR_THICKNESS, maxZ - minZ],
    position: [
      (minX + maxX) / 2,
      elevation + FLOOR_TOP - FLOOR_SINK - FLOOR_THICKNESS / 2,
      (minZ + maxZ) / 2,
    ],
    material: 'green',
  }
}

/** Вершин на кольце горба (кратно 4: четверть кольца на угол клетки). */
const DOME_SEGMENTS = 16

/** Подъём пола горки над FLOOR_TOP в точке локальной z (линейно между точками профиля). */
export function slopeRise(profile: readonly SlopePoint[], z: number): number {
  const first = profile[0]!
  if (z <= first[0]) return first[1]
  for (let i = 1; i < profile.length; i++) {
    const [z1, y1] = profile[i]!
    if (z <= z1) {
      const [z0, y0] = profile[i - 1]!
      return z1 === z0 ? y1 : y0 + ((y1 - y0) * (z - z0)) / (z1 - z0)
    }
  }
  return profile[profile.length - 1]![1]
}

type P3 = readonly [x: number, y: number, z: number]

/** Сборщик сетки пола: общие вершины по координатам, треугольники нормалью вверх. */
class FloorMeshBuilder {
  readonly vertices: number[] = []
  readonly indices: number[] = []
  private readonly index = new Map<string, number>()

  private vertex([x, y, z]: P3): number {
    const k = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`
    let i = this.index.get(k)
    if (i === undefined) {
      i = this.vertices.length / 3
      this.vertices.push(x, y, z)
      this.index.set(k, i)
    }
    return i
  }

  /** Треугольник с нормалью вверх независимо от порядка точек (по проекции на xz). */
  triangle(a: P3, b: P3, c: P3) {
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    const [p, q] = up > 0 ? [b, c] : [c, b]
    this.indices.push(this.vertex(a), this.vertex(p), this.vertex(q))
  }

  /** Четырёхугольник по углам в порядке обхода. */
  quad(a: P3, b: P3, c: P3, d: P3) {
    this.triangle(a, b, c)
    this.triangle(a, c, d)
  }

  /** Целая ровная клетка на высоте y: два треугольника на углах клетки, общих с соседями. */
  cell([cx, , cz]: Vec3, y: number) {
    const h = TILE_SIZE / 2
    this.quad([cx - h, y, cz - h], [cx + h, y, cz - h], [cx + h, y, cz + h], [cx - h, y, cz + h])
  }

  /**
   * Клетка горки: полосы поперёк профиля. На краях клетки вершины только в углах, поэтому
   * с ровными соседями на тех же высотах нет Т-стыков.
   */
  slope([cx, , cz]: Vec3, yaw: number, y: number, profile: readonly SlopePoint[]) {
    const h = TILE_SIZE / 2
    const at = (x: number, [z, rise]: SlopePoint): P3 => {
      const [lx, , lz] = rotateY([x, 0, z], yaw)
      return [cx + lx, y + rise, cz + lz]
    }
    for (let i = 1; i < profile.length; i++) {
      const p0 = profile[i - 1]!
      const p1 = profile[i]!
      this.quad(at(-h, p0), at(h, p0), at(h, p1), at(-h, p1))
    }
  }

  /**
   * Клетка с круглым горбом: центральная вершина, кольца по профилю (по DOME_SEGMENTS вершин)
   * и треугольники от внешнего кольца к углам клетки. Новых вершин на сторонах клетки нет.
   */
  dome([cx, , cz]: Vec3, y: number, profile: readonly SlopePoint[]) {
    const n = DOME_SEGMENTS
    const ring = (r: number, rise: number) =>
      Array.from({ length: n }, (_, i): P3 => {
        const a = (i / n) * Math.PI * 2
        return [cx + Math.cos(a) * r, y + rise, cz + Math.sin(a) * r]
      })
    const center: P3 = [cx, y + profile[0]![1], cz]
    let inner = profile[0]![0] > 0 ? ring(profile[0]![0], profile[0]![1]) : null
    if (inner) for (let i = 0; i < n; i++) this.triangle(center, inner[i]!, inner[(i + 1) % n]!)
    for (let k = 1; k < profile.length; k++) {
      const outer = ring(profile[k]![0], profile[k]![1])
      if (inner)
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          this.quad(inner[i]!, outer[i]!, outer[j]!, inner[j]!)
        }
      else for (let i = 0; i < n; i++) this.triangle(center, outer[i]!, outer[(i + 1) % n]!)
      inner = outer
    }
    // От внешнего кольца к углам клетки: каждый угол берёт четверть кольца, стороны клетки —
    // треугольник из двух углов и вершины кольца напротив середины стороны.
    const h = TILE_SIZE / 2
    const corners: P3[] = [
      [cx + h, y, cz + h],
      [cx - h, y, cz + h],
      [cx - h, y, cz - h],
      [cx + h, y, cz - h],
    ]
    const q = n / 4
    for (let c = 0; c < 4; c++) {
      for (let i = c * q; i < (c + 1) * q; i++)
        this.triangle(corners[c]!, inner![i]!, inner![(i + 1) % n]!)
      this.triangle(corners[c]!, corners[(c + 1) % 4]!, inner![((c + 1) * q) % n]!)
    }
  }

  /**
   * Клетка с прямоугольным проёмом (полуразмеры ax, az): кольцо из 8 треугольников между углами
   * клетки и углами проёма. Новых вершин на сторонах клетки нет, поэтому с соседями нет Т-стыков.
   */
  cellWithOpening([cx, , cz]: Vec3, [hx, , hz]: Vec3, ax: number, az: number, y: number) {
    const h = TILE_SIZE / 2
    const outer: P3[] = [
      [cx - h, y, cz - h],
      [cx + h, y, cz - h],
      [cx + h, y, cz + h],
      [cx - h, y, cz + h],
    ]
    const inner: P3[] = [
      [hx - ax, y, hz - az],
      [hx + ax, y, hz - az],
      [hx + ax, y, hz + az],
      [hx - ax, y, hz + az],
    ]
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      this.quad(outer[i]!, outer[j]!, inner[j]!, inner[i]!)
    }
  }
}

/**
 * Пол клетки с квадратным проёмом вокруг center и стакан под ним. Клетка и лунка подняты
 * на cellPos[1] (подъём тайла).
 */
export function buildHole(cellPos: Vec3, center: Vec3): PlacedHole {
  const half = TILE_SIZE / 2
  const a = HOLE.halfOpening
  const [cx, , cz] = center
  const lift = cellPos[1]
  const floorTop = lift + FLOOR_TOP
  const y = floorTop - FLOOR_THICKNESS / 2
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
  const top = floorTop - FLOOR_SINK
  const floor = [
    // Полосы во всю ширину клетки перед и за проёмом, и две вставки по бокам.
    box(minX, maxX, minZ, cz - a, floorBottom, top),
    box(minX, maxX, cz + a, maxZ, floorBottom, top),
    box(minX, cx - a, cz - a, cz + a, floorBottom, top),
    box(cx + a, maxX, cz - a, cz + a, floorBottom, top),
  ]
  const bottom = floorTop - HOLE.depth
  const t = HOLE.wallThickness
  const cup = [
    box(cx - a - t, cx + a + t, cz - a - t, cz + a + t, bottom - t, bottom),
    box(cx - a - t, cx - a, cz - a, cz + a, bottom, floorBottom),
    box(cx + a, cx + a + t, cz - a, cz + a, bottom, floorBottom),
    box(cx - a - t, cx + a + t, cz - a - t, cz - a, bottom, floorBottom),
    box(cx - a - t, cx + a + t, cz + a, cz + a + t, bottom, floorBottom),
  ]
  // Сенсор — нижняя часть стакана: мяч в нём уже не выкатится.
  const sensor = box(cx - a, cx + a, cz - a, cz + a, bottom, floorTop - HOLE.depth / 2)
  return { position: [cx, floorTop, cz], colliders: [...floor, ...cup], sensor }
}

/**
 * Боксы-страховка пола клетки с проёмом (тайл `gap`): полосы во всю ширину перед проёмом и за ним
 * и две вставки по бокам, опущенные на FLOOR_SINK под сетку, как у ровного пола.
 */
function openingFloorBoxes(
  cellPos: Vec3,
  { halfX, halfZ }: { halfX: number; halfZ: number },
): Box[] {
  const half = TILE_SIZE / 2
  const [cx, lift, cz] = cellPos
  const top = lift + FLOOR_TOP - FLOOR_SINK
  const bottom = top - FLOOR_THICKNESS
  const box = (x0: number, x1: number, z0: number, z1: number): Box => ({
    shape: 'box',
    size: [x1 - x0, top - bottom, z1 - z0],
    position: [(x0 + x1) / 2, (top + bottom) / 2, (z0 + z1) / 2],
    material: 'green',
  })
  return [
    box(cx - half, cx + half, cz - half, cz - halfZ),
    box(cx - half, cx + half, cz + halfZ, cz + half),
    box(cx - half, cx - halfX, cz - halfZ, cz + halfZ),
    box(cx + halfX, cx + half, cz - halfZ, cz + halfZ),
  ]
}

/**
 * Мяч в стакане какой-нибудь лунки: центр внутри проёма и ниже верха пола. Дублирует сенсор:
 * если мяч остановился раньше, чем пришло событие сенсора, попадание всё равно засчитается.
 */
export function isInCup(course: Pick<Course, 'holes'>, [x, y, z]: Vec3): boolean {
  return course.holes.some(
    ({ position: [hx, hy, hz] }) =>
      y < hy &&
      y > hy - HOLE.depth - 0.05 &&
      Math.abs(x - hx) <= HOLE.halfOpening &&
      Math.abs(z - hz) <= HOLE.halfOpening,
  )
}

export class CourseError extends Error {}

/** Трасса уровня по каталогу тайлов. Бросает CourseError, если уровень нельзя собрать. */
/** Шаг этажа, м: подъём одной горки. Тип тайла `имя@k` — тот же тайл на k шагов выше. */
export const LEVEL_STEP = 0.5
/** Наименьшая разница этажей тайлов в одной клетке: под верхним тайлом мяч и бортики проходят. */
export const STACK_MIN_LEVELS = 2

/**
 * Тип тайла без этажа и этаж: `straight@2` → { base: 'straight', level: 2, raised: true }. Этаж,
 * записанный явно, даёт тайлу высокие бортики (raised), на этаже выше земли — и потолок. `@0` — тайл
 * на земле с высокими бортиками без потолка: у подножия спуска быстрый мяч иначе перелетал низкие
 * бортики поворота, а на крыше потолка оставался лежать.
 */
export function parseTileType(type: string): { base: string; level: number; raised: boolean } {
  const at = type.lastIndexOf('@')
  if (at < 0) return { base: type, level: 0, raised: false }
  return { base: type.slice(0, at), level: Number(type.slice(at + 1)), raised: true }
}

/** Описание тайла каталога с учётом этажа в типе: подъём увеличен на этаж × LEVEL_STEP. */
export function tileDefOf(
  catalog: Readonly<Record<string, CourseTileDef>>,
  type: string,
): CourseTileDef | undefined {
  const { base, level, raised } = parseTileType(type)
  const def = catalog[base]
  if (!def || !Number.isInteger(level) || level < 0) return undefined
  if (!raised) return def
  // На этаже бортики невидимо выше, как у приподнятых тайлов: мяч, слетевший с гребня горки,
  // иначе перелетал низкие бортики и падал с этажа.
  // И невидимый потолок над дорожкой (как у приподнятых тайлов): с гребня горки мяч на большой
  // скорости взмывает, а бортики этажа держат только сбоку. Потолок односторонний (core/ceiling.ts).
  if (def.slope || def.track)
    return { ...def, elevation: (def.elevation ?? 0) + level * LEVEL_STEP }
  const walled = def.colliders.some((c) => c.material === 'wall')
  return {
    ...def,
    colliders: def.colliders.map(tallWall),
    elevation: (def.elevation ?? 0) + level * LEVEL_STEP,
    ...(walled && level > 0 ? { lid: FLOOR_TOP + LID_GAP } : {}),
  }
}

/**
 * Низ невидимого потолка над полом приподнятых тайлов и тайлов этажей, м: мяч (диаметр 0,1)
 * может чуть подскочить на гребне, но не улететь.
 */
export const LID_GAP = 0.16

/** Полуразмеры потолка тайла в плане: между бортиками и на всю длину клетки. */
const LID_HALF_X = 0.4
const LID_HALF_Z = 0.5

/** Верх бортиков тайлов на этаже, м над основанием тайла. */
export const LEVEL_WALL_TOP = 0.8

/** Бокс-бортик, продлённый вверх до LEVEL_WALL_TOP (если он ниже). */
function tallWall(c: ColliderDef): ColliderDef {
  if (c.shape !== 'box' || c.material !== 'wall') return c
  const bottom = c.position[1] - c.size[1] / 2
  if (bottom + c.size[1] >= LEVEL_WALL_TOP) return c
  const height = LEVEL_WALL_TOP - bottom
  return {
    ...c,
    size: [c.size[0], height, c.size[2]],
    position: [c.position[0], bottom + height / 2, c.position[2]],
  }
}

/**
 * Тайл, который занимает клетку: на этаже level, а без него — нижний (обычно в клетке один тайл).
 * Для элементов трассы (бустер, препятствие, портал): их высота — высота этого тайла.
 */
export function tileAtCell(
  tiles: readonly PlacedTile[],
  cell: readonly [number, number],
  level?: number,
): PlacedTile | undefined {
  const here = tiles.filter((t) => t.covers.some((c) => c[0] === cell[0] && c[1] === cell[1]))
  if (level !== undefined) return here.find((t) => t.level === level)
  return here.reduce<PlacedTile | undefined>(
    (low, t) => (!low || t.position[1] < low.position[1] ? t : low),
    undefined,
  )
}

export function buildCourse(
  level: Level,
  catalog: Readonly<Record<string, CourseTileDef>>,
  ballRadius: number,
): Course {
  const tiles: PlacedTile[] = []
  /** Ровные клетки по высоте подъёма: боксы-страховка объединяются только на одной высоте. */
  const floorCells = new Map<number, Cell[]>()
  const holes: PlacedHole[] = []
  const trackFloor: number[] = []
  const barrels: PlacedBarrel[] = []
  const ceilings: PlacedCeiling[] = []
  const trackWalls: number[] = []
  const loops: PlacedLoop[] = []
  /** Боксы-страховка вокруг проёмов тайлов `gap`. */
  const openingFloors: Box[] = []
  /** Этажи тайлов в каждой клетке: тайлы друг над другом — не ближе STACK_MIN_LEVELS этажей. */
  const occupied = new Map<string, number[]>()
  const mesh = new FloorMeshBuilder()

  for (const tile of level.tiles) {
    const def = tileDefOf(catalog, tile.type)
    if (!def) throw new CourseError(`${level.id}: неизвестный тайл «${tile.type}»`)
    const tileLevel = Math.round((def.elevation ?? 0) / LEVEL_STEP)
    const yawEarly = degToRad(tile.rot as Rotation)
    const covers = def.track
      ? def.track.footprint.map(([fx, fz]): Cell => {
          const [dx, , dz] = rotateY([fx, 0, fz], yawEarly)
          return [tile.cell[0] + Math.round(dx), tile.cell[1] + Math.round(dz)]
        })
      : tileCells(tile.cell, def.size ?? 1)
    for (const [x, z] of covers) {
      const k = key(x, z)
      const levels = occupied.get(k) ?? []
      if (levels.some((l) => Math.abs(l - tileLevel) < STACK_MIN_LEVELS))
        throw new CourseError(`${level.id}: два тайла в клетке [${k}]`)
      occupied.set(k, [...levels, tileLevel])
    }

    const lift = def.elevation ?? 0
    const [ax, , az] = cellCenter(tile.cell)
    // Тайл 2×2 стоит в центре своего блока.
    const shift = def.size === 2 ? TILE_SIZE / 2 : 0
    // Сплайн-деталь: начало модели на краю клетки со стороны входа.
    const [ox, , oz] = def.track ? rotateY([0, 0, -TILE_SIZE / 2], yawEarly) : [0, 0, 0]
    const cx = ax + shift + ox
    const cz = az + shift + oz
    const position: Vec3 = [cx, lift, cz]
    const yaw = degToRad(tile.rot as Rotation)
    const placed: PlacedTile = {
      type: tile.type,
      cell: tile.cell,
      level: tileLevel,
      position,
      yaw,
      colliders: def.colliders,
      covers,
    }
    tiles.push(placed)
    if (def.lid !== undefined) {
      ceilings.push({
        x: position[0],
        z: position[2],
        yaw,
        halfX: LID_HALF_X,
        halfZ: LID_HALF_Z,
        y: lift + def.lid,
      })
    }

    if (def.track) {
      placed.track = true
      const toWorld = (src: readonly number[], out: number[]) => {
        for (let i = 0; i < src.length; i += 3) {
          const [x, y, z] = rotateY([src[i]!, src[i + 1]!, src[i + 2]!], yaw)
          out.push(x + position[0], y + position[1], z + position[2])
        }
      }
      toWorld(def.track.floor, trackFloor)
      if (def.barrel) barrels.push({ origin: position, yaw, ...def.barrel })
      // Бортики сплайн-деталей — боксы в коллайдерах тайла (каталог); сетка бортиков модели нужна
      // только петле: там мяч ведётся по окружности, а сетка держит отпущенный мяч.
      if (def.loop) toWorld(def.track.walls, trackWalls)
      if (def.loop) loops.push({ origin: position, yaw })
    } else if (def.slope) {
      if (def.hole || def.floor === 'none') {
        throw new CourseError(`${level.id}: горка «${tile.type}» не может быть лункой или без пола`)
      }
      placed.slope = def.slope
      mesh.slope(position, yaw, lift + FLOOR_TOP, def.slope)
      // Рельеф, который начинается и кончается на уровне пола и не уходит ниже него (трамплин,
      // холм): под ним обычный бокс-страховка ровного пола. Под ложбиной бокс лёг бы выше её дна.
      const flatEnds = def.slope[0]![1] === 0 && def.slope[def.slope.length - 1]![1] === 0
      if (flatEnds && def.slope.every(([, rise]) => rise >= 0)) {
        const cells = floorCells.get(lift) ?? []
        cells.push(tile.cell)
        floorCells.set(lift, cells)
      }
    } else if (def.hole) {
      const local = rotateY(def.hole.position, yaw)
      const center: Vec3 = [position[0] + local[0], 0, position[2] + local[2]]
      holes.push(buildHole(position, center))
      mesh.cellWithOpening(position, center, HOLE.halfOpening, HOLE.halfOpening, lift + FLOOR_TOP)
    } else if (def.size === 2) {
      const cells = floorCells.get(lift) ?? []
      for (const c of covers) {
        cells.push(c)
        mesh.cell(cellCenter(c), lift + FLOOR_TOP)
      }
      floorCells.set(lift, cells)
    } else if (def.dome) {
      placed.dome = def.dome
      mesh.dome(position, lift + FLOOR_TOP, def.dome)
      // Под горбом — бокс-страховка ровного пола; под ямой он лёг бы выше её дна.
      if (def.dome.every(([, rise]) => rise >= 0)) {
        const cells = floorCells.get(lift) ?? []
        cells.push(tile.cell)
        floorCells.set(lift, cells)
      }
    } else if (def.opening) {
      const turned = Math.abs(Math.sin(yaw)) > 0.5
      const opening = turned
        ? { halfX: def.opening.halfZ, halfZ: def.opening.halfX }
        : { halfX: def.opening.halfX, halfZ: def.opening.halfZ }
      placed.opening = opening
      mesh.cellWithOpening(position, position, opening.halfX, opening.halfZ, lift + FLOOR_TOP)
      openingFloors.push(...openingFloorBoxes(position, opening))
    } else if ((def.floor ?? 'full') === 'full') {
      const cells = floorCells.get(lift) ?? []
      cells.push(tile.cell)
      floorCells.set(lift, cells)
      mesh.cell(position, lift + FLOOR_TOP)
    }
  }

  if (holes.length === 0) throw new CourseError(`${level.id}: на уровне нет лунки`)
  const startTile = tiles.find((t) => sameCell(t.cell, level.start.cell))
  if (!startTile) throw new CourseError(`${level.id}: старт вне трассы`)
  if (startTile.slope) throw new CourseError(`${level.id}: старт на горке`)
  if (startTile.opening) throw new CourseError(`${level.id}: старт над обрывом`)
  if (startTile.track) throw new CourseError(`${level.id}: старт на сплайн-дорожке`)

  const [sx, sLift, sz] = startTile.position
  const start: Vec3 = [sx, sLift + FLOOR_TOP + level.start.height + ballRadius, sz]

  // Камера за мячом: смещение от лунки к старту (FollowCamera ставит камеру в target + (sin, cos)).
  const hole = holes[0]!.position
  const cameraYaw =
    level.camera?.yaw !== undefined
      ? degToRad(level.camera.yaw)
      : Math.atan2(start[0] - hole[0], start[2] - hole[2])

  const xs = tiles.flatMap((t) => t.covers.map((c) => c[0] * TILE_SIZE))
  const zs = tiles.flatMap((t) => t.covers.map((c) => c[1] * TILE_SIZE))
  const half = TILE_SIZE / 2
  const top = Math.max(
    ...tiles.map(
      (t) => t.position[1] + FLOOR_TOP + Math.max(0, ...(t.slope ?? []).map((p) => p[1])),
    ),
  )
  const bounds = {
    min: [Math.min(...xs) - half, 0, Math.min(...zs) - half] as Vec3,
    max: [Math.max(...xs) + half, top, Math.max(...zs) + half] as Vec3,
  }

  return {
    tiles,
    floors: [
      ...[...floorCells].flatMap(([lift, cells]) =>
        mergeCells(cells).map((r) => floorBox(...r, lift)),
      ),
      ...openingFloors,
    ],
    floorMesh: { vertices: mesh.vertices, indices: mesh.indices },
    trackFloor,
    barrels,
    ceilings,
    trackWalls,
    loops,
    holes,
    start,
    cameraYaw,
    bounds,
  }
}

const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1]

/**
 * Высота верха пола трассы в точке (x, z): с учётом подъёма тайла и профиля горки.
 * null — в клетке нет тайла. Проём лунки не учитывается. Если тайлы стоят друг над другом, y — высота
 * центра мяча: берётся пол под мячом (самый высокий, что не выше мяча с запасом); без y — нижний.
 */
export function floorHeightAt(
  course: Pick<Course, 'tiles'>,
  x: number,
  z: number,
  y?: number,
): number | null {
  const cell: Cell = [Math.round(x / TILE_SIZE), Math.round(z / TILE_SIZE)]
  const here = course.tiles.filter((t) => t.covers.some((c) => sameCell(c, cell)))
  if (here.length === 0) return null
  const below = y === undefined ? [] : here.filter((t) => t.position[1] <= y + LEVEL_STEP / 2)
  const tile = (below.length > 0 ? below : here).reduce((a, t) =>
    (below.length > 0 ? t.position[1] > a.position[1] : t.position[1] < a.position[1]) ? t : a,
  )
  const base = tile.position[1] + FLOOR_TOP
  if (tile.track) return null
  if (tile.opening) {
    const { halfX, halfZ } = tile.opening
    const inside = Math.abs(x - tile.position[0]) < halfX && Math.abs(z - tile.position[2]) < halfZ
    return inside ? null : base
  }
  if (tile.dome)
    return base + slopeRise(tile.dome, Math.hypot(x - tile.position[0], z - tile.position[2]))
  if (!tile.slope) return base
  const [, , lz] = rotateY([x - tile.position[0], 0, z - tile.position[2]], -tile.yaw)
  return base + slopeRise(tile.slope, lz)
}
