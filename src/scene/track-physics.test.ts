/**
 * Сплайн-детали Kenney и петля на настоящем Rapier в node: мир — как в игре (scene/test-world.ts:
 * сетки пола и бортиков из геометрии моделей, ведение мяча по петле core/loop.ts).
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  BOOSTER_KICK,
  boosterDirection,
  boosterZone,
  boostVelocity,
  inBoosterZone,
} from '../core/booster'
import { buildCourse, floorHeightAt, isInCup } from '../core/course'
import type { Booster } from '../core/elements/booster'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

const t = (type: string, x: number, z: number, rot = 0) => ({ type, cell: [x, z], rot })

function build(id: string, tiles: ReturnType<typeof t>[]) {
  return buildCourse(
    LevelSchema.parse({
      version: 1,
      id,
      name: id,
      par: 3,
      start: { cell: [0, 0] },
      tiles: [...tiles, t('hole-square', 8, 0)],
      elements: [],
    }),
    TILE_CATALOG,
    R,
  )
}

/**
 * Удар со старта вдоль +z. Итог: где мяч остановился, самая большая высота и был ли мяч за деталью
 * (z > 5,5) на полосе exitX — после неё он может отскочить от тупика и укатиться назад.
 */
function shoot(course: ReturnType<typeof build>, speed: number, exitX = 0) {
  const tw = makeCourseWorld(course)
  for (let i = 0; i < 10; i++) tw.step()
  tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
  let maxY = 0
  let passed = false
  for (let i = 0; i < 900; i++) {
    tw.step()
    const q = tw.ball.translation()
    maxY = Math.max(maxY, q.y)
    if (q.z > 5.5 && Math.abs(q.x - exitX) < 0.45 && q.y > 0) passed = true
    if (tw.ball.translation().y < -1) break
  }
  const p = tw.ball.translation()
  return { end: { x: p.x, y: p.y, z: p.z }, maxY, passed }
}

describe('петля', () => {
  // Петля с входом из (0, 3): после неё мяч на соседней полосе x = −1, дальше вдоль +z.
  const course = build('loop', [
    t('end', 0, 0, 180),
    t('straight', 0, 1),
    t('straight', 0, 2),
    t('straight', 0, 3),
    t('loop', 0, 4),
    t('straight', -1, 4),
    t('straight', -1, 5),
    t('straight', -1, 6),
    t('end', -1, 7),
  ])

  it('занимает две клетки на входе и две на выходе', () => {
    const loop = course.tiles.find((x) => x.type === 'loop')!
    expect(loop.covers).toEqual([
      [-1, 2],
      [-1, 3],
      [0, 4],
      [0, 5],
    ])
    expect(course.loops).toHaveLength(1)
  })

  it.each([12, 15, 20, 25])(
    'удар %d м/с: мяч проходит петлю и выезжает на соседнюю полосу',
    (speed) => {
      // Сильный мяч может отскочить от тупика и пройти петлю обратно: проверяем, что он побывал
      // на полосе выхода и остался на трассе.
      const { end, maxY, passed } = shoot(course, speed, -1)
      expect(maxY).toBeGreaterThan(3.7)
      expect(passed, JSON.stringify(end)).toBe(true)
      expect(end.y).toBeGreaterThan(0)
    },
  )

  // Плейтест: удар назад с полосы выхода в полную силу уносил мяч за трассу.
  it.each([
    [12, 0],
    [18, 0],
    [25, 0],
    [25, 0.08],
    [25, -0.08],
  ])('удар назад %d м/с (наклон %d): мяч проходит петлю задом и остаётся на трассе', (speed, k) => {
    const tw = makeCourseWorld(course)
    tw.ball.setTranslation({ x: -1, y: 0.113, z: 5.5 }, true)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: k * speed, y: 0, z: -speed }, true)
    let maxY = 0
    for (let i = 0; i < 900; i++) {
      tw.step()
      maxY = Math.max(maxY, tw.ball.translation().y)
      if (tw.ball.translation().y < -1) break
    }
    const p = tw.ball.translation()
    expect(p.y, `мяч в ${JSON.stringify(p)}`).toBeGreaterThan(0)
    expect(maxY).toBeGreaterThan(3.7)
  })

  it('удар назад 6 м/с: скорости не хватает, мяч скатывается на полосу выхода', () => {
    const tw = makeCourseWorld(course)
    tw.ball.setTranslation({ x: -1, y: 0.113, z: 5.5 }, true)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: -6 }, true)
    for (let i = 0; i < 900; i++) tw.step()
    const p = tw.ball.translation()
    expect(p.y).toBeGreaterThan(0)
    expect(Math.abs(p.x + 1)).toBeLessThan(0.45)
  })

  it.each([6, 8])('удар %d м/с: скорости не хватает, мяч скатывается назад', (speed) => {
    const { end, maxY } = shoot(course, speed)
    expect(maxY).toBeLessThan(3.7)
    expect(Math.abs(end.x)).toBeLessThan(0.45)
    expect(end.z).toBeLessThan(4)
    expect(end.y).toBeGreaterThan(0)
  })
})

describe('сплайн-дорожки', () => {
  const piece = (type: string, exitX = 0) =>
    build(type, [
      t('end', 0, 0, 180),
      t('straight', 0, 1),
      t(type, 0, 2),
      t('straight', exitX, 6),
      t('straight', exitX, 7),
      t('end', exitX, 8),
    ])

  it.each([
    ['spline-straight', 0, [6, 8, 12]],
    ['spline-curve', -2, [8, 12, 18]],
    ['spline-bump-down', 0, [8, 12]],
    ['spline-bump-up', 0, [8]],
  ] as const)('%s: мяч проходит деталь и выезжает на следующую клетку', (type, exitX, speeds) => {
    const course = piece(type, exitX)
    for (const speed of speeds) {
      const { end, passed } = shoot(course, speed, exitX)
      expect(passed, `${speed} м/с: мяч в ${JSON.stringify(end)}`).toBe(true)
      expect(end.y, `${speed} м/с: ${JSON.stringify(end)}`).toBeGreaterThan(0)
    }
  })
})

/**
 * Уровни с петлями, сильные удары (плейтест). «Двойная петля» (15-double-loop): удар назад от лунки
 * пробивал бортик S-изгиба, а мяч, не дотянувший до верха петли, падал на перегородку между полосами
 * или сквозь пол изгиба; сорвавшись за верхом петли, мяч падал мимо её пола; пройдя петлю задом,
 * мяч разворачивался бустером, проскакивал зону въезда и улетал по сетке петли. «Петля» (11-loop): мяч после петли на ~26 м/с подлетал от бортика поворота
 * и улетал за трассу. Мяч не должен уходить сквозь трассу; перелёт бортика допустим. Угол от −z: 0° — назад,
 * 180° — вперёд от старта.
 */
const HARD_SHOTS: [string, [number, number, number, number][]][] = [
  [
    '15-double-loop',
    [
      [-3.9, 8.6, 0, 15],
      [-3.9, 8.6, 5, 15],
      [-3.9, 8.6, 0, 25],
      [-3.9, 8.6, 10, 25],
      [-1, 3.2, -10, 25],
      [0, 0.3, 180, 25],
      [0, 0.3, 160, 25],
      // Слабее: мяч не дотягивает до верха петли задом и срывается (за верхом — на другую половину).
      [-4, 8, 0, 15.5],
      [-3.9, 8.6, 8, 17],
      [-2, 4.3, 0, 9.5],
      [-2, 4.3, 0, 14],
      [-2, 4.3, 0, 20],
      [-3.9, 8.6, 0, 20],
    ],
  ],
  [
    '11-loop',
    [
      [0, 0.3, 180, 25],
      [0, 0.3, 160, 20],
      [0, 0.3, 0, 25],
      [0, 2, 190, 25],
      [-1, 5.3, 0, 25],
      [-1.2, 5.8, 0, 11],
      [-1.2, 5.8, 8, 11],
      // Петля задом, бустер сразу за ней разворачивает мяч обратно в петлю.
      [-1, 5.3, 0, 16],
      [-1, 5.3, 0, 25],
    ],
  ],
]

describe.each(HARD_SHOTS)('уровень %s: сильные удары', (id, cases) => {
  const level = LevelSchema.parse(levelFiles.find(([p]) => p.includes(id))![1])
  const course = buildCourse(level, TILE_CATALOG, R)
  const boosters = level.elements.filter((e): e is Booster => e.kind === 'booster')

  function shot(x: number, z: number, deg: number, speed: number, hooksLast: boolean) {
    const state = boosters.map((b) => ({
      b,
      zone: boosterZone(b, course.tiles),
      dir: boosterDirection(b.dir),
      inside: false,
    }))
    const tw = makeCourseWorld(
      course,
      ({ ball }) => {
        for (const q of state) {
          const p = ball.translation()
          const was = q.inside
          q.inside = inBoosterZone(q.zone, [p.x, p.y, p.z], R)
          if (!q.inside) continue
          const kick = was ? 0 : BOOSTER_KICK
          const r = boostVelocity(ball.linvel(), ball.angvel(), q.dir, q.b.targetSpeed, R, kick)
          if (!r.boosted) continue
          ball.setLinvel(r.linvel, true)
          ball.setAngvel(r.angvel, true)
        }
      },
      { hooksLast },
    )
    tw.ball.setTranslation({ x, y: 0.113, z }, true)
    for (let i = 0; i < 5; i++) tw.step()
    const a = (deg * Math.PI) / 180
    tw.ball.setLinvel({ x: Math.sin(a) * speed, y: 0, z: -Math.cos(a) * speed }, true)
    // Высота над полом за последние шаги на обычных тайлах: мяч, покинувший трассу выше бортика,
    // честно перелетел его (невидимых продолжений бортиков и потолков нет) — это не ошибка.
    const recent: number[] = []
    for (let i = 0; i < 1500; i++) {
      tw.step()
      const p = tw.ball.translation()
      const below = floorHeightAt(course, p.x, p.z, p.y - 0.2)
      // Пол над мячом (под этажом) не в счёт.
      const floor = below !== null && below <= p.y ? below : null
      if (floor !== null) {
        recent.push(p.y - floor)
        if (recent.length > 8) recent.shift()
      }
      if (isInCup(course, [p.x, p.y, p.z]) || p.y < -1) break
    }
    return { p: tw.ball.translation(), lift: recent.length ? Math.max(...recent) : 0 }
  }

  it.each(cases)(
    'удар из (%d, %d) под %d° на %d м/с: мяч не уходит сквозь трассу',
    (x, z, deg, speed) => {
      // Бустер до и после логики мяча: в игре порядок обработчиков шага не гарантирован.
      for (const hooksLast of [false, true]) {
        const { p, lift } = shot(x, z, deg, speed, hooksLast)
        const flewOver = lift > 0.2
        expect(
          p.y > -0.5 || flewOver,
          `бустер ${hooksLast ? 'после' : 'до'} мяча: ${JSON.stringify(p)}, над полом ${lift.toFixed(2)}`,
        ).toBe(true)
      }
    },
    30_000,
  )
})

/**
 * «Бочка» (barrel-roll): дорожка делает оборот вокруг своей оси, пол и бортики — формулой
 * (core/barrel.ts), мяч катится по физике. Медленный мяч падает с перевёрнутой части в открытую сторону
 * дорожки, быстрый пролетает её, сохраняя траекторию (к оси не притягивается).
 */
describe('бочка', () => {
  const course = build('barrel', [
    t('end', 0, 0, 180),
    t('straight', 0, 1),
    t('barrel-roll', 0, 2),
    t('straight', 0, 8),
    t('straight', 0, 9),
    t('straight', 0, 10),
    t('end', 0, 11),
  ])
  const barrel = course.barrels[0]!
  const exitZ = barrel.origin[2] + barrel.length

  function shot(x: number, speed: number) {
    const tw = makeCourseWorld(course)
    tw.ball.setTranslation({ x, y: 0.113, z: 0.6 }, true)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
    for (let i = 0; i < 600; i++) {
      tw.step()
      const p = tw.ball.translation()
      if (p.z > exitZ + 0.2) return { through: p.y > 0, at: p }
      if (p.y < -1) return { through: false, at: p }
    }
    return { through: false, at: tw.ball.translation() }
  }

  it('занимает 6 клеток, ось — на высоте центра мяча', () => {
    expect(course.tiles.find((x) => x.type === 'barrel-roll')!.covers).toHaveLength(6)
    expect(barrel.axisY).toBeCloseTo(0.113)
  })

  it.each([3, 6, 8])('медленный мяч (%d м/с) падает с перевёрнутой части', (speed) => {
    const { through, at } = shot(0, speed)
    expect(through, JSON.stringify(at)).toBe(false)
    expect(at.z).toBeLessThan(exitZ)
  })

  it.each([14, 16, 25])('быстрый мяч (%d м/с) пролетает бочку', (speed) => {
    const { through, at } = shot(0, speed)
    expect(through, JSON.stringify(at)).toBe(true)
  })

  it('мяч не притягивается к оси: в начале бочки сохраняет смещение вбок', () => {
    const tw = makeCourseWorld(course)
    tw.ball.setTranslation({ x: 0.2, y: 0.113, z: 0.6 }, true)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: 16 }, true)
    while (tw.ball.translation().z < barrel.origin[2] + 0.5) tw.step()
    expect(tw.ball.translation().x).toBeGreaterThan(0.15)
  })
})
