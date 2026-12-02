/**
 * Этажи трассы: тип тайла `имя@этаж` поднимает тайл на этаж × LEVEL_STEP, тайлы в одной клетке
 * стоят друг над другом не ближе STACK_MIN_LEVELS этажей, высота пола под мячом зависит от его высоты.
 */
import { describe, expect, it } from 'vitest'
import { TILE_CATALOG } from '../scene/tiles/catalog'
import {
  buildCourse,
  floorHeightAt,
  FLOOR_TOP,
  LEVEL_STEP,
  LEVEL_WALL_TOP,
  parseTileType,
  tileAtCell,
  tileDefOf,
} from './course'
import { LevelSchema } from './level-schema'

const t = (type: string, x: number, z: number, rot = 0) => ({ type, cell: [x, z], rot })
const level = (tiles: ReturnType<typeof t>[]) =>
  LevelSchema.parse({
    version: 1,
    id: 'stack',
    name: 'stack',
    par: 3,
    start: { cell: [0, 0] },
    tiles: [...tiles, t('hole-square', 5, 0)],
    elements: [],
  })

describe('этажи', () => {
  it('тип с этажом: подъём и высокие бортики', () => {
    expect(parseTileType('straight@2')).toEqual({ base: 'straight', level: 2, raised: true })
    expect(parseTileType('straight')).toEqual({ base: 'straight', level: 0, raised: false })
    // `@0`: на земле, с высокими бортиками, без потолка.
    const ground = tileDefOf(TILE_CATALOG, 'skew-corner@0')!
    expect(ground.elevation ?? 0).toBe(0)
    expect(ground.colliders.some((c) => c.material === 'green')).toBe(false)
    const def = tileDefOf(TILE_CATALOG, 'straight@2')!
    expect(def.elevation).toBeCloseTo(2 * LEVEL_STEP)
    for (const c of def.colliders) {
      if (c.shape === 'box' && c.material === 'wall')
        expect(c.position[1] + c.size[1] / 2).toBeCloseTo(LEVEL_WALL_TOP)
    }
    // Потолок над дорожкой — ниже следующего этажа.
    const lid = def.colliders.find((c) => c.material === 'green')!
    expect(lid.position[1] + (lid.shape === 'box' ? lid.size[1] / 2 : 0)).toBeLessThan(
      2 * LEVEL_STEP,
    )
    expect(tileDefOf(TILE_CATALOG, 'straight@x')).toBeUndefined()
  })

  it('тайлы друг над другом: не ближе двух этажей', () => {
    const course = buildCourse(
      level([t('end', 0, 0, 180), t('straight', 0, 1), t('straight@2', 0, 1)]),
      TILE_CATALOG,
      0.05,
    )
    expect(course.tiles.filter((x) => x.cell[1] === 1).map((x) => x.level)).toEqual([0, 2])
    expect(() =>
      buildCourse(
        level([t('end', 0, 0, 180), t('straight', 0, 1), t('straight@1', 0, 1)]),
        TILE_CATALOG,
        0.05,
      ),
    ).toThrow(/два тайла/)
  })

  it('пол под мячом: нижний или верхний этаж по высоте мяча', () => {
    const course = buildCourse(
      level([t('end', 0, 0, 180), t('straight', 0, 1), t('straight@2', 0, 1)]),
      TILE_CATALOG,
      0.05,
    )
    expect(floorHeightAt(course, 0, 1, 0.11)).toBeCloseTo(FLOOR_TOP)
    expect(floorHeightAt(course, 0, 1, 1.11)).toBeCloseTo(1 + FLOOR_TOP)
    expect(floorHeightAt(course, 0, 1)).toBeCloseTo(FLOOR_TOP)
    expect(tileAtCell(course.tiles, [0, 1], 2)!.position[1]).toBeCloseTo(1)
    expect(tileAtCell(course.tiles, [0, 1])!.position[1]).toBe(0)
  })
})
