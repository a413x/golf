/**
 * Каталог тайлов: тип → модель Kenney + коллайдеры бортиков (architecture §6).
 * Тип тайла совпадает с именем модели в Kenney Minigolf Kit. Чистые данные, без three.
 *
 * Локальные координаты тайла: клетка от -0.5 до 0.5 по x и z, основание на y = 0, верх пола на
 * FLOOR_TOP. При rot = 0 дорожка идёт вдоль z. Бортики Kenney: толщина 0,1, верх на 0,147.
 * Коллайдеры бортиков выше визуальных, чтобы сильный удар не перебросил мяч.
 */
import type { ColliderDef } from '../../core/colliders'
import {
  FLIGHT_CEILING,
  FLOOR_TOP,
  slopeRise,
  type CourseTileDef,
  type SlopePoint,
} from '../../core/course'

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

/**
 * Верх невидимых продолжений бортиков всех тайлов: чуть выше потолка полёта (FLIGHT_CEILING
 * в core/course.ts). Мяч, взлетевший с трамплина, не выпрыгивает за бортик вбок.
 */
const FLIGHT_WALL_TOP = FLOOR_TOP + FLIGHT_CEILING + 0.2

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

/**
 * Каталог тайлов. У всех бортиков есть невидимое продолжение вверх до FLIGHT_WALL_TOP
 * (у приподнятых тайлов — своё, выше); видимые модели не меняются.
 */
export const TILE_CATALOG: Readonly<Record<string, CourseTileDef>> = Object.fromEntries(
  Object.entries(BASE_CATALOG).map(([type, def]) => [
    type,
    { ...def, colliders: tallWalls(def.colliders, FLIGHT_WALL_TOP) },
  ]),
)

/** Все модели каталога: для предзагрузки. */
export const ALL_MODELS: readonly string[] = [
  ...new Set(Object.values(TILE_CATALOG).map((t) => t.model)),
]
