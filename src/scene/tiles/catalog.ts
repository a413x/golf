/**
 * Каталог тайлов: тип → модель Kenney + коллайдеры бортиков (architecture §6).
 * Тип тайла совпадает с именем модели в Kenney Minigolf Kit. Чистые данные, без three.
 *
 * Локальные координаты тайла: клетка от -0.5 до 0.5 по x и z, основание на y = 0, верх пола на
 * FLOOR_TOP. При rot = 0 дорожка идёт вдоль z. Бортики Kenney: толщина 0,1, верх на 0,147.
 * Коллайдеры бортиков выше визуальных, чтобы сильный удар не перебросил мяч.
 */
import type { ColliderDef } from '../../core/colliders'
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

/** Подъём приподнятых тайлов: верх горки `ramp`. Под ними опоры Kenney `supports-low` (0,5 м). */
export const RAISED = 0.5

/**
 * Бортики горки вдоль z по обеим сторонам: по кускам профиля, каждый кусок — вертикальный бокс
 * от пола в начале куска (с запасом вниз) до верха бортика над полом в его конце.
 */
function slopeWalls(profile: readonly SlopePoint[], pieces = 5): ColliderDef[] {
  const walls: ColliderDef[] = []
  for (let i = 0; i < pieces; i++) {
    const z0 = -0.5 + i / pieces
    const z1 = z0 + 1 / pieces
    const bottom = FLOOR_TOP + slopeRise(profile, z0) - 0.05
    const top = WALL_TOP + slopeRise(profile, z1)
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

export const TILE_CATALOG: Readonly<Record<string, CourseTileDef>> = {
  straight: { model: model('straight'), colliders: [wallX(-1), wallX(1)] },
  start: { model: model('start'), colliders: [wallX(-1), wallX(1)] },
  /** Тупик: закрыт со стороны +z. */
  end: { model: model('end'), colliders: [wallX(-1), wallX(1), wallZ(1)] },
  /** Поворот: открыт в −x и −z, бортики по +x и +z. */
  corner: { model: model('corner'), colliders: [wallX(1), wallZ(1)] },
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
    colliders: [wallX(-1, -0.5, 0), wallX(1, -0.5, 0), ...roundEnd()],
    hole: HOLE_CENTER,
  },
  'hole-open': { model: model('hole-open'), colliders: [], hole: HOLE_CENTER },

  /** Горка: подъём на RAISED вдоль +z, дальше — приподнятые тайлы. Вниз — rot 180. */
  ramp: { model: model('ramp'), colliders: slopeWalls(RAMP_PROFILE), slope: RAMP_PROFILE },
  // Приподнятые тайлы: тайл Kenney на опорах supports-low, модель собрана scripts/compose-glb.mjs.
  'straight-raised': {
    model: model('straight-raised'),
    colliders: [wallX(-1), wallX(1)],
    elevation: RAISED,
  },
  'corner-raised': {
    model: model('corner-raised'),
    colliders: [wallX(1), wallZ(1)],
    elevation: RAISED,
  },
  'hole-round-raised': {
    model: model('hole-round-raised'),
    colliders: [wallX(-1, -0.5, 0), wallX(1, -0.5, 0), ...roundEnd()],
    hole: HOLE_CENTER,
    elevation: RAISED,
  },
}

/** Флажок над лункой (только визуал). */
export const FLAG_MODEL = model('flag-red')

/** Все модели каталога: для предзагрузки. */
export const ALL_MODELS: readonly string[] = [
  ...new Set([...Object.values(TILE_CATALOG).map((t) => t.model), FLAG_MODEL]),
]
