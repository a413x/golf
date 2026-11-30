import { describe, expect, it } from 'vitest'
import { TILE_CATALOG } from '../scene/tiles/catalog'
import { buildCourse, CourseError, FLOOR_TOP, HOLE, isInCup, mergeCells, rotateY } from './course'
import { LevelSchema, type Level } from './level-schema'

const level = (tiles: Level['tiles'], extra: Partial<Level> = {}): Level =>
  LevelSchema.parse({
    version: 1,
    id: 'test',
    name: 'Тест',
    par: 2,
    start: { cell: [0, 0] },
    tiles,
    ...extra,
  })

describe('rotateY', () => {
  it('поворачивает как rotation.y в three: +x → −z на 90°', () => {
    const [x, , z] = rotateY([1, 0, 0], Math.PI / 2)
    expect(x).toBeCloseTo(0)
    expect(z).toBeCloseTo(-1)
  })
})

describe('mergeCells', () => {
  it('объединяет прямую в один прямоугольник', () => {
    expect(
      mergeCells([
        [0, 0],
        [0, 1],
        [0, 2],
      ]),
    ).toEqual([[0, 0, 0, 2]])
  })

  it('L-образную трассу — в два прямоугольника без пересечений', () => {
    const rects = mergeCells([
      [0, 0],
      [0, 1],
      [1, 1],
      [2, 1],
    ])
    const area = rects.reduce((s, [x0, z0, x1, z1]) => s + (x1 - x0 + 1) * (z1 - z0 + 1), 0)
    expect(area).toBe(4)
    expect(rects.length).toBe(2)
  })
})

describe('buildCourse', () => {
  const straight = level([
    { type: 'end', cell: [0, 0], rot: 180 },
    { type: 'straight', cell: [0, 1], rot: 0 },
    { type: 'hole-round', cell: [0, 2], rot: 0 },
  ])

  it('ставит мяч на пол стартовой клетки', () => {
    const course = buildCourse(straight, TILE_CATALOG, 0.05)
    expect(course.start).toEqual([0, FLOOR_TOP + 0.05, 0])
  })

  it('объединяет ровные полы и строит лунку отдельно', () => {
    const course = buildCourse(straight, TILE_CATALOG, 0.05)
    expect(course.floors).toHaveLength(1)
    expect(course.floors[0]!.size).toEqual([1, expect.any(Number), 2])
    expect(course.holes).toHaveLength(1)
    expect(course.holes[0]!.position).toEqual([0, FLOOR_TOP, 2])
  })

  it('проём лунки шире мяча, сенсор внутри стакана', () => {
    const { sensor } = buildCourse(straight, TILE_CATALOG, 0.05).holes[0]!
    expect(2 * HOLE.halfOpening).toBeGreaterThan(2 * 0.05)
    expect(sensor.position[1] + sensor.size[1] / 2).toBeLessThan(FLOOR_TOP)
  })

  it('камера по умолчанию смотрит со стороны старта на лунку', () => {
    const { cameraYaw } = buildCourse(straight, TILE_CATALOG, 0.05)
    // Лунка по +z от старта: камера сзади, со стороны −z.
    expect(Math.cos(cameraYaw)).toBeCloseTo(-1)
  })

  it('отказывается собирать уровень без лунки, с чужим тайлом или двумя тайлами в клетке', () => {
    expect(() =>
      buildCourse(level([{ type: 'straight', cell: [0, 0], rot: 0 }]), TILE_CATALOG, 0.05),
    ).toThrow(CourseError)
    expect(() =>
      buildCourse(level([{ type: 'nope', cell: [0, 0], rot: 0 }]), TILE_CATALOG, 0.05),
    ).toThrow(/неизвестный тайл/)
    expect(() =>
      buildCourse(
        level([
          { type: 'hole-open', cell: [0, 0], rot: 0 },
          { type: 'straight', cell: [0, 0], rot: 0 },
        ]),
        TILE_CATALOG,
        0.05,
      ),
    ).toThrow(/два тайла/)
  })

  it('isInCup: мяч в стакане, но не на полу рядом и не над проёмом', () => {
    const course = buildCourse(straight, TILE_CATALOG, 0.05)
    expect(isInCup(course, [0, -0.05, 2])).toBe(true)
    expect(isInCup(course, [0, FLOOR_TOP + 0.05, 2])).toBe(false)
    expect(isInCup(course, [0.2, -0.05, 2])).toBe(false)
  })
})
