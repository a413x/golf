/**
 * Каталог тайлов: тип → модель Kenney + коллайдеры бортиков (architecture §6).
 * Тип тайла совпадает с именем модели в Kenney Minigolf Kit. Чистые данные, без three.
 *
 * Локальные координаты тайла: клетка от -0.5 до 0.5 по x и z, основание на y = 0, верх пола на
 * FLOOR_TOP. При rot = 0 дорожка идёт вдоль z. Бортики Kenney: толщина 0,1, верх на 0,147.
 * Коллайдеры бортиков выше визуальных, чтобы сильный удар не перебросил мяч.
 */
import type { ColliderDef } from '../../core/colliders'
import { DEFAULT_PHYSICS_CONFIG } from '../../core/physics-config'
import { TRACK_MESHES } from './track-meshes'
import { FLOOR_TOP, slopeRise, type CourseTileDef, type SlopePoint } from '../../core/course'

const WALL_TOP = 0.3
const WALL_T = 0.1
const h = WALL_TOP - FLOOR_TOP
const y = FLOOR_TOP + h / 2

/** Бортик вдоль z у края x = side·0.5, от z0 до z1. */
const wallX = (side: 1 | -1, z0 = -0.5, z1 = 0.5): ColliderDef => ({
  shape: 'box',
  size: [WALL_T, h, z1 - z0],
  position: [side * (0.5 - WALL_T / 2), y, (z0 + z1) / 2],
  material: 'wall',
})

/** Бортик вдоль x у края z = side·0.5, от x0 до x1. */
const wallZ = (side: 1 | -1, x0 = -0.5, x1 = 0.5): ColliderDef => ({
  shape: 'box',
  size: [x1 - x0, h, WALL_T],
  position: [(x0 + x1) / 2, y, side * (0.5 - WALL_T / 2)],
  material: 'wall',
})

/**
 * Полукруглый торец лунки hole-round: дуга радиусом 0.4..0.5 вокруг центра тайла со стороны +z,
 * собранная из коротких боксов.
 */
function roundEnd(segments = 10): ColliderDef[] {
  const r = 0.5 - WALL_T / 2
  const chord = 2 * 0.5 * Math.sin(Math.PI / segments / 2) + 0.02
  return Array.from({ length: segments }, (_, i) => {
    const a = (Math.PI * (i + 0.5)) / segments // 0..π: от +x через +z к −x
    return {
      shape: 'box',
      size: [WALL_T, h, chord],
      position: [Math.cos(a) * r, y, Math.sin(a) * r],
      rotation: [0, -a, 0],
      material: 'wall',
    } satisfies ColliderDef
  })
}

/**
 * Верх невидимых продолжений бортиков у приподнятых тайлов. Сильный удар через диагональ поворота
 * влетает на горку на ~17 м/с, мяч отрывается на её выпуклом верху и летит над площадкой на высоте
 * до ~0,5 м над полом: обычный верх 0,3 его не держит, и мяч улетал за трассу.
 */
const RAISED_WALL_TOP = 0.8

/**
 * Бортики-боксы тайла, продлённые вверх до top (над полом тайла); визуальные бортики не меняются.
 * Бортик, который уже выше top, не трогаем.
 */
function tallWalls(defs: ColliderDef[], top: number): ColliderDef[] {
  return defs.map((d) => {
    if (d.shape !== 'box' || d.material !== 'wall') return d
    const bottom = d.position[1] - d.size[1] / 2
    if (bottom + d.size[1] >= top) return d
    const height = top - bottom
    return {
      ...d,
      size: [d.size[0], height, d.size[2]],
      position: [d.position[0], bottom + height / 2, d.position[2]],
    }
  })
}

/**
 * Невидимый «потолок» над горкой и приподнятой площадкой. Мяч держит скорость на подъёме и на
 * большой скорости отрывается на выпуклом верху горки: без потолка сильный удар улетал за трассу.
 * Низ потолка на LID_GAP над полом: мяч (диаметр 0,1) может чуть подскочить на гребне, но не улететь.
 * Толстый, чтобы быстрый мяч не проскочил его за шаг; материал пола — не упругий.
 */
export const LID_GAP = 0.16
const LID_T = 0.3
const LID_WIDTH = 0.8

/**
 * Потолок над горкой — ровный, на высоте потолка площадки (верх профиля + LID_GAP), а не вдоль
 * склона. На подъёме он так же ловит мяч, слетевший с гребня. Потолок вдоль склона на спуске
 * мешал: быстрый мяч честно взлетает с гребня, бился о потолок, терял скорость и «прилипал»
 * к склону (плейтест). Под ровным потолком мяч летит по своей траектории.
 */
function rampLid(profile: readonly SlopePoint[]): ColliderDef {
  return {
    shape: 'box',
    size: [LID_WIDTH, LID_T, 1],
    position: [0, FLOOR_TOP + profileTop(profile) + LID_GAP + LID_T / 2, 0],
    material: 'green',
  }
}

/** Верх ровного потолка горки: бортики горки поднимаются до него, мяч под потолком не вылетит вбок. */
const rampLidTop = (profile: readonly SlopePoint[]) =>
  FLOOR_TOP + profileTop(profile) + LID_GAP + LID_T

const profileTop = (profile: readonly SlopePoint[]) => profile[profile.length - 1]![1]

/** Потолок над ровным приподнятым тайлом. */
const flatLid = (): ColliderDef => ({
  shape: 'box',
  size: [LID_WIDTH, LID_T, 1],
  position: [0, FLOOR_TOP + LID_GAP + LID_T / 2, 0],
  material: 'green',
})

const model = (name: string) => `models/kenney/${name}.glb`
const HOLE_CENTER = { position: [0, FLOOR_TOP, 0] as const }

/**
 * Профиль пола горки Kenney `ramp`: плавная S-образная кривая, подъём на 0,5 м за одну клетку
 * (вдоль +z при rot = 0), наклон до 34° в середине, на обоих краях — горизонтально. Точки сняты
 * с верхних граней модели: [z, подъём над FLOOR_TOP].
 */
export const RAMP_PROFILE: readonly SlopePoint[] = [
  [-0.5, 0],
  [-0.461, 0.0036],
  [-0.418, 0.014],
  [-0.372, 0.0304],
  [-0.324, 0.052],
  [-0.273, 0.0781],
  [-0.221, 0.108],
  [-0.167, 0.1409],
  [-0.112, 0.176],
  [-0.056, 0.2126],
  [0, 0.25],
  [0.056, 0.2874],
  [0.112, 0.324],
  [0.167, 0.3591],
  [0.221, 0.392],
  [0.273, 0.4219],
  [0.324, 0.448],
  [0.372, 0.4696],
  [0.418, 0.486],
  [0.461, 0.4964],
  [0.5, 0.5],
]

/**
 * Трамплин (Kenney `ramp-sharp`): ровный пол, посередине клин на 8,4 см (около 9,5°) с кромкой
 * на z = 0,25. Мяч взлетает с кромки. У модели за кромкой вертикальный обрыв; у физики — крутой
 * спуск на 8 см (под траекторией взлёта его не видно). Тонкую вертикальную грань мяч, летящий
 * назад после отскока, пробивал и проваливался внутрь клина, а бокс на её месте мешал взлёту.
 */
export const JUMP_PROFILE: readonly SlopePoint[] = [
  [-0.5, 0],
  [-0.25, 0],
  [0.25, 0.084],
  [0.33, 0],
  [0.5, 0],
]

/** Верх видимых препятствий Kenney (блоки, разделители, вставки сужений), м. */
const OBSTACLE_TOP = 0.147

/**
 * Стенка-бокс вдоль отрезка a→b (локальные x, z тайла), толщиной t, сдвинутая от отрезка в сторону
 * точки away: лицевая сторона стенки лежит на отрезке. Верх — top.
 */
function segmentWall(
  [ax, az]: readonly [number, number],
  [bx, bz]: readonly [number, number],
  away: readonly [number, number],
  t = 0.05,
  top = OBSTACLE_TOP,
): ColliderDef {
  const dx = bx - ax
  const dz = bz - az
  const len = Math.hypot(dx, dz)
  let nx = -dz / len
  let nz = dx / len
  const mx = (ax + bx) / 2
  const mz = (az + bz) / 2
  if ((away[0] - mx) * nx + (away[1] - mz) * nz < 0) {
    nx = -nx
    nz = -nz
  }
  const bottom = FLOOR_TOP - 0.05
  return {
    shape: 'box',
    size: [t, top - bottom, len + 0.01],
    position: [mx + (nx * t) / 2, (top + bottom) / 2, mz + (nz * t) / 2],
    rotation: [0, Math.atan2(dx, dz), 0],
    material: 'wall',
  }
}

/** Стенка ломаной с высотой бортика (у поворотов — как у обычных бортиков, а не блоков). */
const asLaneWall = (c: ColliderDef): ColliderDef =>
  c.shape === 'box'
    ? { ...c, size: [c.size[0], h, c.size[2]], position: [c.position[0], y, c.position[2]] }
    : c

/**
 * Верх коллайдеров выступов сужений: невидимо выше бортика. На широком плоском верху выступа
 * высотой с бортик (0,3 м при видимых 0,15) мяч, подлетевший от лопасти мельницы или кочки,
 * оставался лежать — казалось, что он утонул в выступе (плейтест).
 */
const INSERT_TOP = 0.8
const INSERT_H = INSERT_TOP - FLOOR_TOP
const INSERT_Y = FLOOR_TOP + INSERT_H / 2
/** Шаг полосок заливки под скосом выступа по x, м. */
const FILL_STEP = 0.02
const asInsertWall = (c: ColliderDef): ColliderDef =>
  c.shape === 'box'
    ? {
        ...c,
        size: [c.size[0], INSERT_H, c.size[2]],
        position: [c.position[0], INSERT_Y, c.position[2]],
      }
    : c

/**
 * Сплошной выступ сужения у бортика стороны side (1 — +x, −1 — −x) по контуру pts (вершины для
 * стороны +x): гладкая лицевая стенка вдоль контура и заливка боксами от контура до бортика, до INSERT_TOP. Тонкие стенки по контуру были полыми: мяч, подпрыгнув или пробив стенку, застревал
 * внутри выступа (плейтест).
 */
function insert(pts: readonly (readonly [number, number])[], side: 1 | -1): ColliderDef[] {
  const contour = side === 1 ? pts : mirrorX(pts)
  const face = polyWalls(contour, [side * 0.5, 0]).map(asInsertWall)
  const fill: ColliderDef[] = []
  for (let i = 1; i < pts.length; i++) {
    const [xa, za] = pts[i - 1]!
    const [xb, zb] = pts[i]!
    // Под скосом — полосками по z: бокс полосы от дальней от дорожки точки скоса до бортика,
    // щель между скосом и заливкой не больше полосы.
    const n = Math.max(1, Math.ceil(Math.abs(xb - xa) / FILL_STEP))
    for (let k = 0; k < n; k++) {
      const t0 = k / n
      const t1 = (k + 1) / n
      const za0 = za + (zb - za) * t0
      const za1 = za + (zb - za) * t1
      const z0 = Math.min(za0, za1)
      const z1 = Math.max(za0, za1)
      const x0 = Math.max(xa + (xb - xa) * t0, xa + (xb - xa) * t1)
      const x1 = 0.45
      if (z1 - z0 < 1e-3 || x1 - x0 < 1e-3) continue
      fill.push({
        shape: 'box',
        size: [x1 - x0, INSERT_H, z1 - z0],
        position: [side * ((x0 + x1) / 2), INSERT_Y, (z0 + z1) / 2],
        material: 'wall',
      })
    }
  }
  return [...face, ...fill]
}

/** Вершины ломаной, отражённые по x: вставки сужений симметричны. */
const mirrorX = (pts: readonly (readonly [number, number])[]) =>
  pts.map(([x, z]) => [-x, z] as const)

/** Стенки вдоль ломаной pts, сдвинутые в сторону away. */
const polyWalls = (
  pts: readonly (readonly [number, number])[],
  away: readonly [number, number],
): ColliderDef[] => pts.slice(1).map((p, i) => segmentWall(pts[i]!, p, away))

/**
 * Тоннель Kenney: блок над дорожкой (z от −0,375 до 0,375, верх 0,3 м) с проходами. openings —
 * проходы по x на высоте мяча (сняты разрезом модели); остальное — стенки-боксы, над проходами —
 * перемычка выше мяча.
 */
function tunnel(
  openings: readonly (readonly [number, number])[],
  { half = 0.375, top = 0.3, lintel = 0.21 } = {},
): ColliderDef[] {
  const bottom = FLOOR_TOP - 0.05
  const inner = 0.4
  const walls: ColliderDef[] = []
  let x = -inner
  for (const [x0, x1] of [...openings, [inner, inner] as const]) {
    if (x0 - x > 1e-3)
      walls.push({
        shape: 'box',
        size: [x0 - x, top - bottom, half * 2],
        position: [(x + x0) / 2, (top + bottom) / 2, 0],
        material: 'wall',
      })
    x = x1
  }
  walls.push({
    shape: 'box',
    size: [inner * 2, top - lintel, half * 2],
    position: [0, (top + lintel) / 2, 0],
    material: 'wall',
  })
  return walls
}

/**
 * Дуга бортика из коротких боксов: лицевая сторона на радиусе r вокруг (cx, cz), толщина WALL_T
 * в сторону side (1 — наружу от центра, −1 — к центру), углы от a0 до a1 (от +x к +z).
 */
function arcWall(
  cx: number,
  cz: number,
  r: number,
  side: 1 | -1,
  a0: number,
  a1: number,
  segments: number,
): ColliderDef[] {
  const rm = r + (side * WALL_T) / 2
  const da = (a1 - a0) / segments
  const chord = 2 * rm * Math.sin(Math.abs(da) / 2) + 0.02
  return Array.from({ length: segments }, (_, i) => {
    const a = a0 + (i + 0.5) * da
    return {
      shape: 'box',
      size: [WALL_T, h, chord],
      position: [cx + Math.cos(a) * rm, y, cz + Math.sin(a) * rm],
      rotation: [0, -a, 0],
      material: 'wall',
    } satisfies ColliderDef
  })
}

/** Столбик бортика в углу клетки (как у поворотов Kenney). */
const post = (x: number, z: number): ColliderDef => ({
  shape: 'box',
  size: [WALL_T, h, WALL_T],
  position: [x, y, z],
  material: 'wall',
})

/**
 * Яма `bump-down-walls`: плоское дно радиусом 0,15 на 3,3 см ниже пола, конус (~12°) до 0,3.
 * Быстрый мяч выезжает из ямы по склону и подпрыгивает — как с вала.
 */
export const PIT_PROFILE: readonly SlopePoint[] = [
  [0, -0.0333],
  [0.15, -0.0333],
  [0.3, 0],
]
/**
 * Выступы квадратного сужения narrow-square по стороне +x: ровная грань посередине и длинные скосы
 * к бортику (контур верха модели). Раньше был прямоугольник без скосов: сквозь углы выступа мяч
 * проходил (плейтест).
 */
const NARROW_SQUARE: readonly (readonly [number, number])[] = [
  [0.4, -0.5],
  [0.2, -0.25],
  [0.2, 0.25],
  [0.4, 0.5],
]
/**
 * Большой скошенный поворот skew-large-corner (блок 2×2, локальные −1…1): лицевые стороны
 * внутренней и внешней стенок — диагонали x + z ≈ −0,82 и ≈ 0,07 со скруглёнными концами у краёв.
 */
const SKEW_LARGE_INNER: readonly (readonly [number, number])[] = [
  [-1, 0.1],
  [-0.904, 0.081],
  [0.081, -0.904],
  [0.1, -1],
]
const SKEW_LARGE_OUTER: readonly (readonly [number, number])[] = [
  [-1, 0.9],
  [-0.8, 0.846],
  [-0.717, 0.783],
  [0.783, -0.717],
  [0.846, -0.8],
  [0.9, -1],
]

/** Мяч под тоннелем и замком не виден: пока он в этом боксе (с запасом у входа), модель прозрачна. */
const TUNNEL_SEE_THROUGH = { min: [-0.45, 0, -0.6], max: [0.45, 0.45, 0.6] } as const
const CASTLE_SEE_THROUGH = { min: [-0.45, 0, -0.45], max: [0.45, 0.75, 0.45] } as const
/** Прозрачна только надстройка: блок тоннеля и башни замка; пол (0,063) и бортики по краям — нет. */
const TUNNEL_PART = { min: [-0.41, 0.07, -0.4], max: [0.41, 0.5, 0.4] } as const
const CASTLE_PART = { min: [-0.5, 0.07, -0.22], max: [0.5, 0.8, 0.22] } as const

/** Профили рельефа Kenney вдоль z (подъём над полом), сняты с моделей. */
export const HILL_ROUND_PROFILE: readonly SlopePoint[] = [
  [-0.5, 0],
  [-0.25, 0],
  [-0.2129, 0.0249],
  [-0.1733, 0.0456],
  [-0.1317, 0.062],
  [-0.0887, 0.0738],
  [-0.0446, 0.081],
  [0, 0.0834],
  [0.0446, 0.081],
  [0.0887, 0.0738],
  [0.1317, 0.062],
  [0.1733, 0.0456],
  [0.2129, 0.0249],
  [0.25, 0],
  [0.5, 0],
]
export const HILL_SQUARE_PROFILE: readonly SlopePoint[] = [
  [-0.5, 0],
  [-0.25, 0],
  [-0.125, 0.0834],
  [0.125, 0.0834],
  [0.25, 0],
  [0.5, 0],
]
export const CREST_PROFILE: readonly SlopePoint[] = [
  [-0.5, 0],
  [-0.25, 0],
  [-0.125, -0.03],
  [0.125, -0.03],
  [0.25, 0],
  [0.5, 0],
]
/** Горб `bump`: плоский верх радиусом 0,15 на 3,3 см, конус до радиуса 0,3. */
export const BUMP_PROFILE: readonly SlopePoint[] = [
  [0, 0.0334],
  [0.15, 0.0334],
  [0.3, 0],
]

/** Вставка сужения narrow-round по стороне +x: дуга от бортика к середине (0,233 м от оси). */
const NARROW_ROUND: readonly (readonly [number, number])[] = [
  [0.4, -0.5],
  [0.35, -0.426],
  [0.309, -0.347],
  [0.276, -0.263],
  [0.252, -0.177],
  [0.238, -0.089],
  [0.233, 0],
  [0.238, 0.089],
  [0.252, 0.177],
  [0.276, 0.263],
  [0.309, 0.347],
  [0.35, 0.426],
  [0.4, 0.5],
]
/** Вставка narrow-block по стороне +x: прямоугольный выступ со срезанными углами. */
const NARROW_BLOCK: readonly (readonly [number, number])[] = [
  [0.4, -0.25],
  [0.25, -0.25],
  [0.2, -0.2],
  [0.2, 0.2],
  [0.25, 0.25],
  [0.4, 0.25],
]
/** Треугольный блок obstacle-triangle у угла (−x, −z); второй — такой же, повёрнутый на 180°. */
const TRIANGLE: readonly (readonly [number, number])[] = [
  [-0.03, -0.276],
  [-0.276, -0.276],
  [-0.276, -0.03],
  [-0.03, -0.276],
]
const TRIANGLE_INSIDE = [-0.2, -0.2] as const
/** Квадрат внутри треугольника у угла (−x, −z), sign −1 — у противоположного угла. */
const triangleFill = (sign: 1 | -1): ColliderDef => ({
  shape: 'box',
  size: [0.12, 0.147 - (FLOOR_TOP - 0.05), 0.12],
  position: [sign * -0.216, (0.147 + FLOOR_TOP - 0.05) / 2, sign * -0.216],
  material: 'wall',
})

/** Подъём приподнятых тайлов: верх горки `ramp`. Опор под ними нет — трасса висит «островом». */
export const RAISED = 0.5

/**
 * Бортики горки вдоль z по обеим сторонам: по кускам профиля, каждый кусок — вертикальный бокс
 * от пола в начале куска (с запасом вниз) до ровного потолка горки: мяч, слетевший с гребня на спуске,
 * летит под потолком и не выпрыгивает вбок. Выше видимого бортика они невидимы, как у приподнятых тайлов.
 */
function slopeWalls(profile: readonly SlopePoint[], pieces = 5): ColliderDef[] {
  const walls: ColliderDef[] = []
  for (let i = 0; i < pieces; i++) {
    const z0 = -0.5 + i / pieces
    const z1 = z0 + 1 / pieces
    const bottom = FLOOR_TOP + slopeRise(profile, z0) - 0.05
    const top = rampLidTop(profile)
    for (const side of [-1, 1]) {
      walls.push({
        shape: 'box',
        size: [WALL_T, top - bottom, z1 - z0],
        position: [side * (0.5 - WALL_T / 2), (top + bottom) / 2, (z0 + z1) / 2],
        material: 'wall',
      })
    }
  }
  return walls
}

/** Сплошной ромб `obstacle-diamond`: квадрат со стороной 0,351 м, повёрнутый на 45°. */
const DIAMOND: ColliderDef = {
  shape: 'box',
  size: [0.248 * Math.SQRT2, OBSTACLE_TOP - (FLOOR_TOP - 0.05), 0.248 * Math.SQRT2],
  position: [0, (OBSTACLE_TOP + FLOOR_TOP - 0.05) / 2, 0],
  rotation: [0, Math.PI / 4, 0],
  material: 'wall',
}

const BASE_CATALOG: Readonly<Record<string, CourseTileDef>> = {
  straight: { model: model('straight'), colliders: [wallX(-1), wallX(1)] },
  start: { model: model('start'), colliders: [wallX(-1), wallX(1)] },
  /** Тупик: закрыт со стороны +z. */
  end: { model: model('end'), colliders: [wallX(-1), wallX(1), wallZ(1)] },
  /** Поворот: открыт в −x и −z, бортики по +x и +z. */
  corner: { model: model('corner'), colliders: [wallX(1), wallZ(1)] },
  /**
   * Поворот со срезанным углом (Kenney `skew-corner`): открыт в −x и −z, как `corner`, внешний угол
   * срезан диагональным бортиком по линии x + z ≈ 0,03 (толщина 0,1), во внутреннем углу столбик.
   * Пол у модели — треугольник; физический пол полный, но за бортик мяч не попадает.
   */
  'skew-corner': {
    model: model('skew-corner'),
    partialFloor: true,
    colliders: [
      {
        shape: 'box',
        size: [WALL_T, h, 1.3],
        position: [0.0165, y, 0.0165],
        rotation: [0, -Math.PI / 4, 0],
        material: 'wall',
      },
      { shape: 'box', size: [WALL_T, h, WALL_T], position: [-0.45, y, -0.45], material: 'wall' },
    ],
  },
  side: { model: model('side'), colliders: [wallX(1)] },
  open: { model: model('open'), colliders: [] },
  /** Лунка в тупике: закрыт со стороны +z. */
  'hole-square': {
    model: model('hole-square'),
    colliders: [wallX(-1), wallX(1), wallZ(1)],
    hole: HOLE_CENTER,
  },
  /** Лунка с полукруглым торцом со стороны +z. */
  'hole-round': {
    model: model('hole-round'),
    partialFloor: true,
    colliders: [wallX(-1, -0.5, 0), wallX(1, -0.5, 0), ...roundEnd()],
    hole: HOLE_CENTER,
  },
  'hole-open': { model: model('hole-open'), colliders: [], hole: HOLE_CENTER },

  /** Горка: подъём на RAISED вдоль +z, дальше — приподнятые тайлы. Вниз — rot 180. */
  ramp: {
    model: model('ramp'),
    colliders: [...slopeWalls(RAMP_PROFILE), rampLid(RAMP_PROFILE)],
    slope: RAMP_PROFILE,
  },
  /** Трамплин: клин посередине клетки, взлёт в сторону +z. */
  jump: {
    model: model('ramp-sharp'),
    colliders: [wallX(-1), wallX(1)],
    slope: JUMP_PROFILE,
  },
  /**
   * Обрыв (Kenney `gap`): проём в полу 0,4 × 0,5 м посередине клетки, под ним пустота.
   * Углы проёма у модели срезаны, физический проём — прямоугольник.
   */
  gap: {
    model: model('gap'),
    colliders: [wallX(-1), wallX(1)],
    opening: { halfX: 0.2, halfZ: 0.25 },
  },
  // Городские тайлы Kenney (уровни 3–4). Коллайдеры сняты с моделей: карта высот и разрез.
  /** Тоннель с широким проходом (~35 см на высоте мяча). */
  'tunnel-wide': {
    seeThrough: TUNNEL_SEE_THROUGH,
    fadePart: TUNNEL_PART,
    model: model('tunnel-wide'),
    colliders: [wallX(-1), wallX(1), ...tunnel([[-0.175, 0.175]])],
  },
  /** Тоннель с узким проходом (15 см при диаметре мяча 10 см). */
  'tunnel-narrow': {
    seeThrough: TUNNEL_SEE_THROUGH,
    fadePart: TUNNEL_PART,
    model: model('tunnel-narrow'),
    colliders: [wallX(-1), wallX(1), ...tunnel([[-0.075, 0.075]])],
  },
  /** Тоннель с двумя проходами по бокам от опоры. */
  'tunnel-double': {
    seeThrough: TUNNEL_SEE_THROUGH,
    fadePart: TUNNEL_PART,
    model: model('tunnel-double'),
    colliders: [
      wallX(-1),
      wallX(1),
      ...tunnel([
        [-0.29, -0.085],
        [0.085, 0.29],
      ]),
    ],
  },
  /** Вал поперёк дорожки: дуга высотой 8,3 см. */
  'hill-round': {
    model: model('hill-round'),
    colliders: [wallX(-1), wallX(1)],
    slope: HILL_ROUND_PROFILE,
  },
  /** Вал с плоским верхом. */
  'hill-square': {
    model: model('hill-square'),
    colliders: [wallX(-1), wallX(1)],
    slope: HILL_SQUARE_PROFILE,
  },
  /** Ложбина поперёк дорожки, глубина 3 см. */
  crest: {
    model: model('crest'),
    colliders: [wallX(-1), wallX(1)],
    slope: CREST_PROFILE,
  },
  /** Круглый горб посередине дорожки с бортиками (кочка). */
  'bump-walls': {
    model: model('bump-walls'),
    colliders: [wallX(-1), wallX(1)],
    dome: BUMP_PROFILE,
  },
  /** Круглый горб посередине открытой клетки (без бортиков). */
  bump: { model: model('bump'), colliders: [], dome: BUMP_PROFILE },
  /** Два треугольных блока по диагонали, клетка без бортиков. */
  'obstacle-triangle': {
    model: model('obstacle-triangle'),
    colliders: [
      ...polyWalls(TRIANGLE, TRIANGLE_INSIDE),
      // Заливка внутри треугольников: полые стенки пропускали мяч внутрь.
      triangleFill(1),
      triangleFill(-1),
      ...polyWalls(
        TRIANGLE.map(([x, z]) => [-x, -z] as const),
        [-TRIANGLE_INSIDE[0], -TRIANGLE_INSIDE[1]],
      ),
    ],
  },
  /** Ромб посередине клетки без бортиков. */
  'obstacle-diamond': {
    model: model('obstacle-diamond'),
    colliders: [DIAMOND],
  },
  /** Дорожка, разделённая стенкой посередине на две полосы. */
  split: {
    model: model('split'),
    colliders: [
      wallX(-1),
      wallX(1),
      { shape: 'box', size: [0.1, h, 1], position: [0, y, 0], material: 'wall' },
    ],
  },
  /** Т-развилка: стенка со стороны +z, выходы в ±x, столбики в углах со стороны −z. */
  'split-t': {
    model: model('split-t'),
    colliders: [
      wallZ(1),
      { shape: 'box', size: [WALL_T, h, WALL_T], position: [-0.45, y, -0.45], material: 'wall' },
      { shape: 'box', size: [WALL_T, h, WALL_T], position: [0.45, y, -0.45], material: 'wall' },
    ],
  },
  /** Т-развилка с ромбом посередине: мяч со входа уходит от ромба влево или вправо. */
  'split-t-diamond': {
    model: model('split-t'),
    colliders: [
      wallZ(1),
      { shape: 'box', size: [WALL_T, h, WALL_T], position: [-0.45, y, -0.45], material: 'wall' },
      { shape: 'box', size: [WALL_T, h, WALL_T], position: [0.45, y, -0.45], material: 'wall' },
      DIAMOND,
    ],
    decor: {
      model: model('obstacle-diamond'),
      clip: { min: [-0.27, FLOOR_TOP + 0.003, -0.27], max: [0.27, 0.5, 0.27] },
    },
  },
  /** Плавное сужение до 0,47 м посередине. */
  'narrow-round': {
    model: model('narrow-round'),
    colliders: [wallX(-1), wallX(1), ...insert(NARROW_ROUND, 1), ...insert(NARROW_ROUND, -1)],
  },
  /** Сужение выступами до 0,4 м на длине 0,5 м. */
  'narrow-block': {
    model: model('narrow-block'),
    colliders: [wallX(-1), wallX(1), ...insert(NARROW_BLOCK, 1), ...insert(NARROW_BLOCK, -1)],
  },
  // Египетские тайлы Kenney (уровни 5–6).
  /**
   * Скруглённый поворот: открыт в −x и −z, как `corner`; бортик — дуга радиусом 0,9 м вокруг
   * внутреннего угла (−0,5; −0,5), во внутреннем углу столбик. За дугой пола у модели нет.
   */
  'round-corner-a': {
    model: model('round-corner-a'),
    partialFloor: true,
    colliders: [...arcWall(-0.5, -0.5, 0.9, 1, 0, Math.PI / 2, 10), post(-0.45, -0.45)],
  },
  /**
   * Большой плавный поворот на 2×2 клетки: дорожка — кольцо радиусами 1,1–1,9 м вокруг угла
   * блока (−1; −1). Вход с −x в ряду +z, выход в −z в столбце +x.
   */
  'round-large-corner': {
    model: model('round-large-corner'),
    size: 2,
    partialFloor: true,
    colliders: [
      ...arcWall(-1, -1, 1.1, -1, 0, Math.PI / 2, 8),
      ...arcWall(-1, -1, 1.9, 1, 0, Math.PI / 2, 14),
    ],
  },
  /** Большой поворот на 2×2 клетки с прямыми диагональными стенками. */
  'skew-large-corner': {
    model: model('skew-large-corner'),
    size: 2,
    partialFloor: true,
    colliders: [
      ...polyWalls(SKEW_LARGE_INNER, [-1, -1]).map(asLaneWall),
      ...polyWalls(SKEW_LARGE_OUTER, [1, 1]).map(asLaneWall),
    ],
  },
  /** Замок: две башни поперёк дорожки и проезд шириной 0,25 м под аркой. */
  castle: {
    seeThrough: CASTLE_SEE_THROUGH,
    fadePart: CASTLE_PART,
    model: model('castle'),
    colliders: [
      wallX(-1),
      wallX(1),
      ...tunnel([[-0.125, 0.125]], { half: 0.175, top: 0.65, lintel: 0.22 }),
    ],
  },
  /** Круглая яма посередине открытой клетки (без бортиков). */
  'bump-down': { model: model('bump-down'), colliders: [], dome: PIT_PROFILE },
  /** Круглая яма посередине дорожки с бортиками. */
  'bump-down-walls': {
    model: model('bump-down-walls'),
    colliders: [wallX(-1), wallX(1)],
    dome: PIT_PROFILE,
  },
  /** Сужение прямоугольными выступами до 0,4 м на длине 0,5 м. */
  'narrow-square': {
    model: model('narrow-square'),
    colliders: [wallX(-1), wallX(1), ...insert(NARROW_SQUARE, 1), ...insert(NARROW_SQUARE, -1)],
  },
  /** Начало развилки: разделитель со стороны +z (продолжается тайлом `split`). */
  'split-start': {
    model: model('split-start'),
    colliders: [
      wallX(-1),
      wallX(1),
      { shape: 'box', size: [0.1, h, 0.5], position: [0, y, 0.25], material: 'wall' },
    ],
  },
  /** Конец бортиков: со стороны −z столбики, дальше дорожка без бортиков. */
  'walls-to-open': {
    model: model('walls-to-open'),
    colliders: [post(-0.45, -0.45), post(0.45, -0.45)],
  },
  // Приподнятые тайлы: обычная модель Kenney на высоте RAISED, без опор (плейтест 2026-11-30).
  'straight-raised': {
    model: model('straight'),
    colliders: [...tallWalls([wallX(-1), wallX(1)], RAISED_WALL_TOP), flatLid()],
    elevation: RAISED,
  },
  'corner-raised': {
    model: model('corner'),
    colliders: [...tallWalls([wallX(1), wallZ(1)], RAISED_WALL_TOP), flatLid()],
    elevation: RAISED,
  },
  /** Приподнятые тайлы без бортиков (Kenney `open`, `hole-open`): с них мяч может упасть. */
  'open-raised': {
    model: model('open'),
    colliders: [flatLid()],
    elevation: RAISED,
  },
  'hole-open-raised': {
    model: model('hole-open'),
    colliders: [flatLid()],
    hole: HOLE_CENTER,
    elevation: RAISED,
  },
  'hole-round-raised': {
    model: model('hole-round'),
    partialFloor: true,
    colliders: [
      ...tallWalls([wallX(-1, -0.5, 0), wallX(1, -0.5, 0), ...roundEnd()], RAISED_WALL_TOP),
      flatLid(),
    ],
    hole: HOLE_CENTER,
    elevation: RAISED,
  },
}

export const TILE_CATALOG: Readonly<Record<string, CourseTileDef>> = BASE_CATALOG

type V3 = readonly [number, number, number]

/**
 * Верх бортиков-боксов сплайн-деталей: выше видимого, как у приподнятых тайлов. Мяч на ~25 м/с
 * отскакивал от бортика изгиба вверх на ~0,6 м и улетал за трассу поверх обычного бортика.
 */
const TRACK_RAIL_TOP = RAISED_WALL_TOP

/**
 * Бортики сплайн-детали — боксы вдоль кромок пола (rails из track-meshes.ts), как у обычных тайлов:
 * по боксу на отрезок кромки, снаружи дорожки, до TRACK_RAIL_TOP, с наклоном вдоль кромки (бугры).
 * Бортики-сетки из модели сильный мяч пробивал (S-изгиб «Двойной петли», плейтест).
 */
function railBoxes(rails: readonly (readonly V3[])[]): ColliderDef[] {
  const boxes: ColliderDef[] = []
  const t = WALL_T
  const below = 0.05
  const above = TRACK_RAIL_TOP - FLOOR_TOP
  rails.forEach((rail, side) => {
    const other = rails[1 - side]!
    for (let i = 1; i < rail.length; i++) {
      const p = rail[i - 1]!
      const q = rail[i]!
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const
      const len = Math.hypot(d[0], d[1], d[2])
      const Z = [d[0] / len, d[1] / len, d[2] / len] as const
      const hz = Math.hypot(Z[0], Z[2])
      // Поперёк кромки, горизонтально. Знак X не меняем: тогда Y = Z × X смотрит вверх (с X наружу
      // у одной из кромок Y смотрел вниз, и бокс уходил под пол — оставался порожек, мяч на нём взлетал).
      const X = [Z[2] / hz, 0, -Z[0] / hz] as const
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2] as const
      const o = other[Math.min(i, other.length - 1)]!
      // Наружу — от другой кромки.
      const out = (mid[0] - o[0]) * X[0] + (mid[2] - o[2]) * X[2] < 0 ? -t / 2 : t / 2
      const Y = [
        Z[1] * X[2] - Z[2] * X[1],
        Z[2] * X[0] - Z[0] * X[2],
        Z[0] * X[1] - Z[1] * X[0],
      ] as const
      const up = (above - below) / 2
      boxes.push({
        shape: 'box',
        size: [t, above + below, len + 0.02],
        position: [
          mid[0] + X[0] * out + Y[0] * up,
          mid[1] + X[1] * out + Y[1] * up,
          mid[2] + X[2] * out + Y[2] * up,
        ],
        rotation: eulerXYZ(X, Y, Z),
        material: 'wall',
      })
    }
  })
  return boxes
}

/** Углы Эйлера (порядок XYZ, как в three) для поворота с осями-столбцами X, Y, Z. */
function eulerXYZ(X: V3, Y: V3, Z: V3): [number, number, number] {
  const m13 = Z[0]
  const b = Math.asin(Math.max(-1, Math.min(1, m13)))
  if (Math.abs(m13) < 0.9999) return [Math.atan2(-Z[1], Z[2]), b, Math.atan2(-Y[0], X[0])]
  return [Math.atan2(Y[2], Y[1]), b, 0]
}

/**
 * «Сплайн»-детали Kenney (петля, изгиб, бугры): пол — треугольники модели (`track-meshes.ts`, делает
 * scripts/gen-track-meshes.py), бортики — боксы вдоль кромок пола. Пола-клетки нет: пол — сама модель.
 */
for (const [type, mesh] of Object.entries(TRACK_MESHES)) {
  ;(TILE_CATALOG as Record<string, CourseTileDef>)[type] = {
    model: model(mesh.model),
    colliders: railBoxes(mesh.rails),
    floor: 'none',
    track: mesh,
    loop: type === 'loop',
  }
}

/**
 * Ось «бочки» — на высоте центра мяча, лежащего на полу. Детали Kenney закручены вокруг линии
 * основания дорожки: поворачивающийся пол тогда сам бил летящий мяч и сбивал его с дорожки. Вершины
 * детали сдвигаются так, что закрутка идёт вокруг оси на этой высоте (rollVertex): мяч, летящий
 * прямо, остаётся на оси, а дорожка поворачивается вокруг него.
 */
export const ROLL_AXIS_Y = FLOOR_TOP + DEFAULT_PHYSICS_CONFIG.ball.radius

/**
 * Вершина закрученной детали (сырые координаты модели, z от 0 до 4, четверть оборота) → координаты
 * бочки: ось закрутки переносится на ROLL_AXIS_Y, деталь сжимается по z в scaleZ раз, поворачивается
 * вокруг оси бочки на rollDeg и сдвигается на z.
 */
export function rollVertex(
  x: number,
  y: number,
  z: number,
  piece: { z: number; rollDeg: number; scaleZ: number },
): [number, number, number] {
  const h = ROLL_AXIS_Y
  // Закрутка детали: нормаль пола (sin θ, cos θ), θ от 0 до 90° по длине. Сдвиг переносит ось
  // поворота с линии основания на высоту h.
  const t = (Math.PI / 2) * (z / 4)
  const x1 = x - h * Math.sin(t)
  const y1 = y + h - h * Math.cos(t) - h
  const a = (piece.rollDeg * Math.PI) / 180
  return [
    x1 * Math.cos(a) - y1 * Math.sin(a),
    x1 * Math.sin(a) + y1 * Math.cos(a) + h,
    z * piece.scaleZ + piece.z,
  ]
}

/**
 * «Бочка»: дорожка делает полный оборот вокруг своей оси на ROLL_LENGTH клетках вдоль +z. Четыре детали
 * Kenney `spline-default-straight-skew-left-side` (четверть оборота на 4 м), каждая повёрнута на
 * следующую четверть и сжата по длине. Мяч в ней не ведётся:
 * мяч катится по физике (пол и бортики — формулой, core/barrel.ts); на перевёрнутой части медленный
 * мяч падает в открытую сторону дорожки. Отрисовка — детали Kenney с осью, перенесённой rollVertex.
 */
/** Длина бочки, м (клеток). */
const ROLL_LENGTH = 6
const ROLL_PIECES = [0, 1, 2, 3].map((i) => ({
  model: model('spline-default-straight-skew-left-side'),
  z: (ROLL_LENGTH / 4) * i,
  rollDeg: -90 * i,
  scaleZ: ROLL_LENGTH / 16,
}))
;(TILE_CATALOG as Record<string, CourseTileDef>)['barrel-roll'] = {
  model: model('spline-default-straight-skew-left-side'),
  colliders: [],
  floor: 'none',
  pieces: ROLL_PIECES,
  track: {
    floor: [],
    walls: [],
    footprint: Array.from({ length: ROLL_LENGTH }, (_, i) => [0, i] as const),
  },
  barrel: { length: ROLL_LENGTH, turns: 1, axisY: ROLL_AXIS_Y },
}

/** Все модели каталога: для предзагрузки. */
export const ALL_MODELS: readonly string[] = [
  ...new Set(
    Object.values(TILE_CATALOG).flatMap((t) => [t.model, ...(t.decor ? [t.decor.model] : [])]),
  ),
]
