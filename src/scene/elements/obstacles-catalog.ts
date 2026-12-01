/**
 * Каталог движущихся препятствий (F-31): имя модели из JSON уровня → модели Kenney и коллайдеры
 * примитивами (architecture §6). Чистые данные, без three.
 *
 * Препятствие ставится на обычный тайл трассы (обычно `straight`) и не имеет своего пола.
 * Координаты — система элемента, как у тайла: центр клетки, y = 0 на основании тайла, верх пола на
 * FLOOR_TOP; при rot = 0 дорожка идёт вдоль z. Часть `base` неподвижна, часть `moving` — kinematic-тело,
 * движущееся по `motion` из JSON вокруг точки `pivot`; её модель и коллайдеры заданы относительно pivot.
 */
import type { ColliderDef } from '../../core/colliders'
import { FLOOR_TOP } from '../../core/course'
import type { Vec3 } from '../../core/math'

export interface ObstacleModel {
  /** Путь к GLB относительно public/. */
  path: string
  /** Взять только этот узел GLB (с потомками), без его собственного смещения. */
  node?: string
  /** Убрать узлы с этими именами (подвижные части, которые рисует moving). */
  exclude?: readonly string[]
  /**
   * Оставить только треугольники, центр которых внутри бокса (координаты модели). Так из тайла
   * Kenney вырезается отдельная деталь: блок из `obstacle-block` без пола и бортиков.
   */
  clip?: { min: Vec3; max: Vec3 }
  /** Где стоит начало координат модели. */
  position?: Vec3
  scale?: Vec3
}

export interface ObstaclePart {
  model: ObstacleModel
  colliders: ColliderDef[]
}

export interface ObstacleDef {
  /** Неподвижная часть (домик мельницы). */
  base?: ObstaclePart
  /**
   * Пока мяч внутри этого бокса (система элемента), препятствие становится полупрозрачным,
   * чтобы было видно мяч и куда целиться.
   */
  seeThrough?: { min: Vec3; max: Vec3 }
  /** Подвижная часть: модель и коллайдеры относительно pivot. */
  moving: ObstaclePart & { pivot: Vec3 }
}

/** Верх коллайдеров препятствий, как у бортиков: сильный удар не перебросит мяч. */
const TOP = 0.3

const model = (name: string) => `models/kenney/${name}.glb`

/** Бокс по двум углам. */
const box = (min: Vec3, max: Vec3, rotation?: Vec3): ColliderDef => ({
  shape: 'box',
  size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
  position: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  rotation,
  material: 'wall',
})

/**
 * Мельница `structure-windmill`: домик с арочным тоннелем по центру, лопасти перед входом
 * со стороны −z. Тоннель в коллайдерах — прямоугольный.
 *
 * Домик растянут по ширине в `scaleX` раз: в оригинале (0,8 м, тоннель 0,26 м) пройти мельницу
 * было слишком трудно. Теперь тоннель 0,34 м, а домик 1,04 м ложится краями на бортики дорожки.
 *
 * Лопасти в оригинале висят выше проёма и мяча не задевают, поэтому ось опущена с 0,96 до 0,90:
 * нижний конец лопасти проходит в 5,7 см над полом — мяч (диаметр 10 см) под ним не проскочит.
 * Ниже опускать нельзя: на высоте мяча лопасть тогда заметает почти всю ширину дорожки, прижимает
 * мяч к бортику, и решатель выстреливает его через стенку (obstacle-physics.test.ts). Сейчас на высоте
 * мяча лопасть заходит не дальше ±0,27 от центра: между ней и бортиком всегда остаётся место для мяча.
 * Лопасти не растягиваются.
 */
const WINDMILL_SCALE_X = 1.3
/**
 * Мельница растянута и по высоте: тоннель 0,21 м вместо 0,16 (плейтест: отверстие было низким).
 * Лопасти и их ось масштабируются так же, относительно пола: ось остаётся на своём месте на фасаде,
 * нижний конец лопасти — в 7,4 см над полом, мяч (диаметр 10 см) под ним по-прежнему не проскочит.
 */
const WINDMILL_SCALE_Y = 1.3
const WINDMILL = {
  scaleX: WINDMILL_SCALE_X,
  scaleY: WINDMILL_SCALE_Y,
  houseHalfX: 0.4 * WINDMILL_SCALE_X,
  houseHalfZ: 0.4,
  tunnelHalf: 0.13 * WINDMILL_SCALE_X,
  tunnelTop: FLOOR_TOP + 0.16 * WINDMILL_SCALE_Y,
  houseTop: FLOOR_TOP + 0.95 * WINDMILL_SCALE_Y,
  /** Лопасть в GLB: длина от оси 0,773, полуширина 0,104, толщина 0,092 (до масштаба). */
  armLength: 0.775 * WINDMILL_SCALE_Y,
  armHalfWidth: 0.105 * WINDMILL_SCALE_Y,
  armHalfDepth: 0.046 * WINDMILL_SCALE_Y,
  tipAboveFloor: 0.057 * WINDMILL_SCALE_Y,
}
const HUB: Vec3 = [0, FLOOR_TOP + WINDMILL.tipAboveFloor + WINDMILL.armLength, -0.446]

/** Лопасти — две перекрещенные планки по диагоналям, как в модели. */
const bladeColliders = (): ColliderDef[] => {
  const { armLength: l, armHalfWidth: w, armHalfDepth: d } = WINDMILL
  return [-Math.PI / 4, Math.PI / 4].map((a) => box([-w, -l, -d], [w, l, d], [0, 0, a]))
}

/**
 * Блок из `obstacle-block`: 0,2 по x, длина по z укорочена с 0,7 до 0,56. Вращаясь в дорожке шириной
 * 0,8, он оставляет у бортиков щель 0,1+ — мяч не зажимается между блоком и стенкой.
 */
const BLOCK = { halfWidth: 0.1, halfLength: 0.28, lengthScale: 0.8 }

export const OBSTACLE_CATALOG: Readonly<Record<string, ObstacleDef>> = {
  windmill: {
    base: {
      model: {
        path: model('structure-windmill'),
        exclude: ['blades'],
        position: [0, FLOOR_TOP, 0],
        scale: [WINDMILL.scaleX, WINDMILL.scaleY, 1],
      },
      colliders: (() => {
        const { houseHalfX: hx, houseHalfZ: hz, tunnelHalf: t, tunnelTop, houseTop } = WINDMILL
        return [
          box([-hx, FLOOR_TOP, -hz], [-t, houseTop, hz]),
          box([t, FLOOR_TOP, -hz], [hx, houseTop, hz]),
          box([-t, tunnelTop, -hz], [t, houseTop, hz]),
        ]
      })(),
    },
    // Мяч в тоннеле или прямо перед ним, под лопастями.
    seeThrough: {
      min: [-WINDMILL.houseHalfX, 0, -WINDMILL.houseHalfZ - 0.25],
      max: [WINDMILL.houseHalfX, WINDMILL.tunnelTop + 0.1, WINDMILL.houseHalfZ],
    },
    moving: {
      pivot: HUB,
      model: {
        path: model('structure-windmill'),
        node: 'blades',
        scale: [WINDMILL.scaleY, WINDMILL.scaleY, WINDMILL.scaleY],
      },
      colliders: bladeColliders(),
    },
  },
  /** Блок-стенка: вращается вокруг y (турникет) или ездит туда-обратно (pingpong). */
  block: {
    moving: {
      pivot: [0, 0, 0],
      model: {
        path: model('obstacle-block'),
        clip: { min: [-0.13, FLOOR_TOP + 0.003, -0.37], max: [0.13, 0.2, 0.37] },
        scale: [1, 1, BLOCK.lengthScale],
      },
      colliders: [
        box(
          [-BLOCK.halfWidth, FLOOR_TOP + 0.002, -BLOCK.halfLength],
          [BLOCK.halfWidth, TOP, BLOCK.halfLength],
        ),
      ],
    },
  },
}

/** Все модели препятствий: для предзагрузки. */
export const OBSTACLE_MODELS: readonly string[] = [
  ...new Set(
    Object.values(OBSTACLE_CATALOG).flatMap((d) => [
      ...(d.base ? [d.base.model.path] : []),
      d.moving.model.path,
    ]),
  ),
]
