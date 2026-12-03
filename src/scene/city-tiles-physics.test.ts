/**
 * Городские тайлы Kenney на настоящем Rapier в node: мир — как в игре (scene/test-world.ts).
 * Дорожка вдоль +z: тупик-старт, прямая, проверяемый тайл в клетке z = 2, прямые и тупик.
 * Проверяем, что мяч проходит тоннели, холмы, ложбину, горб и сужения и не проваливается,
 * а в стенки и блоки (разделитель, тоннель вне прохода, треугольник, ромб) не проходит насквозь.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCourse, floorHeightAt } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

function lane(type: string) {
  const tile = (t: string, z: number, rot = 0) => ({ type: t, cell: [0, z], rot })
  const level = LevelSchema.parse({
    version: 1,
    id: `lane-${type}`,
    name: type,
    par: 3,
    start: { cell: [0, 0] },
    tiles: [
      tile('end', 0, 180),
      tile('straight', 1),
      tile(type, 2),
      tile('straight', 3),
      tile('straight', 4),
      tile('end', 5),
      { type: 'hole-square', cell: [3, 0], rot: 0 },
    ],
    elements: [],
  })
  return buildCourse(level, TILE_CATALOG, R)
}

/** Мяч из точки (x, 0.6) катится вдоль +z со скоростью speed. Итог: самая дальняя z и провал. */
function roll(type: string, speed: number, x = 0) {
  const course = lane(type)
  const tw = makeCourseWorld(course)
  tw.ball.setTranslation({ x, y: floorHeightAt(course, x, 0.6)! + R, z: 0.6 }, true)
  for (let i = 0; i < 5; i++) tw.step()
  tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
  tw.ball.setAngvel({ x: speed / R, y: 0, z: 0 }, true)
  let maxZ = -Infinity
  let minGap = Infinity
  for (let i = 0; i < 240; i++) {
    tw.step()
    const p = tw.ball.translation()
    maxZ = Math.max(maxZ, p.z)
    const f = floorHeightAt(course, p.x, p.z)
    if (f !== null) minGap = Math.min(minGap, p.y - R - f)
  }
  const p = tw.ball.translation()
  return { maxZ, minGap, end: { x: p.x, y: p.y, z: p.z } }
}

describe('городские тайлы: мяч проходит', () => {
  const passable: [string, number][] = [
    ['tunnel-wide', 0],
    ['tunnel-narrow', 0],
    ['tunnel-double', 0.19],
    ['tunnel-double', -0.19],
    ['hill-round', 0],
    ['hill-square', 0],
    ['crest', 0],
    ['bump', 0.35],
    ['split', 0.2],
    ['split', -0.2],
    ['narrow-round', 0],
    ['narrow-block', 0],
  ]
  it.each(passable)('%s (x = %d): мяч проезжает клетку и не проваливается в пол', (type, x) => {
    // Вал крутой (~34°): быстрый мяч с него взлетает, как с трамплина, — это честно. Вал мяч
    // переваливает примерно с 2,4 м/с; у самого порога он может остановиться на плоской вершине.
    const speeds = type.startsWith('hill') ? [3, 5] : [2.5, 5, 10]
    for (const speed of speeds) {
      const { maxZ, minGap, end } = roll(type, speed, x)
      expect(maxZ, `${speed} м/с: мяч в ${JSON.stringify(end)}`).toBeGreaterThan(2.6)
      // Мяч может чуть просесть в сетку пола, но не провалиться.
      expect(minGap, `${speed} м/с`).toBeGreaterThan(-0.02)
      expect(end.y).toBeGreaterThan(0)
    }
  })

  it.each([2.5, 5])('холм: медленный мяч %d м/с переваливает вал', (speed) => {
    expect(roll('hill-round', speed).maxZ).toBeGreaterThan(2.6)
  })
})

describe('городские тайлы: стенки и блоки держат мяч', () => {
  const blocked: [string, number][] = [
    ['tunnel-wide', 0.3],
    ['tunnel-narrow', 0.15],
    ['tunnel-double', 0],
    ['split', 0],
    ['obstacle-diamond', 0],
    ['narrow-block', 0.3],
  ]
  it.each(blocked)('%s (x = %d): удар 20 м/с не проходит насквозь', (type, x) => {
    const { maxZ } = roll(type, 20, x)
    expect(maxZ).toBeLessThan(2.1)
  })

  it('obstacle-triangle: удар в треугольник отражается', () => {
    const { maxZ } = roll('obstacle-triangle', 10, -0.18)
    expect(maxZ).toBeLessThan(2.1)
  })
})

describe('выступы сужений сплошные', () => {
  // Плейтест: мяч оказывался внутри полого выступа (видна только макушка над блоком).
  it.each(['narrow-round', 'narrow-block', 'narrow-square'])(
    '%s: удары под углом в выступ не загоняют мяч внутрь',
    (type) => {
      const course = lane(type)
      // С подскоком: мяч перелетал низкую стенку выступа и падал внутрь.
      for (const speed of [5, 12, 25])
        for (const vy of [0, 1.5, 2.5])
          for (const [x, vx] of [
            [0.15, 0.4],
            [-0.15, -0.4],
            [0.3, 0],
            [-0.3, 0],
          ] as const) {
            const tw = makeCourseWorld(course)
            tw.ball.setTranslation({ x, y: floorHeightAt(course, x, 0.6)! + R, z: 0.6 }, true)
            for (let i = 0; i < 5; i++) tw.step()
            tw.ball.setLinvel({ x: vx * speed, y: vy, z: speed }, true)
            for (let i = 0; i < 240; i++) {
              tw.step()
              const p = tw.ball.translation()
              // Внутри — центр мяча ниже верха выступа (0,147): мяч, лежащий на выступе, не внутри.
              const inInsert = Math.abs(p.x) > 0.27 && Math.abs(p.z - 2) < 0.2 && p.y < 0.147
              expect(inInsert, `${speed} м/с, вверх ${vy}, из x = ${x}: ${JSON.stringify(p)}`).toBe(
                false,
              )
            }
          }
    },
    60_000,
  )

  // Плейтест: мяч, подлетевший над выступом (лопасть мельницы, кочка), оставался лежать на его
  // невидимом верху — казалось, что он утонул в выступе. Мяч должен скатиться обратно на пол.
  it.each(['narrow-round', 'narrow-block', 'narrow-square'])(
    '%s: подлетевший над выступом мяч на нём не остаётся',
    (type) => {
      const course = lane(type)
      for (const [x, vx] of [
        [0.15, 1],
        [-0.15, -1],
        [0.2, 2],
      ] as const)
        for (const vy of [2.5, 3.5]) {
          const tw = makeCourseWorld(course)
          tw.ball.setTranslation({ x, y: floorHeightAt(course, x, 2)! + R, z: 2 }, true)
          for (let i = 0; i < 5; i++) tw.step()
          tw.ball.setLinvel({ x: vx, y: vy, z: 0 }, true)
          for (let i = 0; i < 300; i++) tw.step()
          const p = tw.ball.translation()
          expect(p.y, `вверх ${vy}, из x = ${x}: ${JSON.stringify(p)}`).toBeLessThan(0.15)
        }
    },
  )

  // Плейтест: у narrow-square были коллайдеры прямоугольником без скосов — медленный мяч, пущенный
  // в скошенный угол выступа, проходил сквозь модель. Центр мяча не должен заходить за контур.
  it('narrow-square: медленный мяч в скошенный угол выступа отскакивает', () => {
    const course = lane('narrow-square')
    /** Граница выступа по |x| при локальном z клетки: ровная грань 0,2 и скосы к бортику 0,4. */
    const faceX = (z: number) => (Math.abs(z) <= 0.25 ? 0.2 : 0.2 + (Math.abs(z) - 0.25) * 0.8)
    for (const [z0, sz] of [
      [1.2, 1],
      [2.8, -1],
    ] as const)
      for (const deg of [20, 35, 50, 65])
        for (const speed of [1, 2, 4])
          for (const sx of [1, -1]) {
            const tw = makeCourseWorld(course)
            tw.ball.setTranslation({ x: 0, y: floorHeightAt(course, 0, z0)! + R, z: z0 }, true)
            for (let i = 0; i < 5; i++) tw.step()
            const a = (deg * Math.PI) / 180
            tw.ball.setLinvel(
              { x: sx * Math.sin(a) * speed, y: 0, z: sz * Math.cos(a) * speed },
              true,
            )
            for (let i = 0; i < 240; i++) {
              tw.step()
              const p = tw.ball.translation()
              const z = p.z - 2
              if (Math.abs(z) >= 0.5) continue
              expect(
                Math.abs(p.x),
                `${speed} м/с под ${deg}° из z = ${z0}: ${JSON.stringify(p)}`,
              ).toBeLessThan(faceX(z) - R + 0.02)
            }
          }
  })
})
