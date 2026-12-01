import { describe, expect, it } from 'vitest'
import { TILE_CATALOG } from '../scene/tiles/catalog'
import { RAISED, RAMP_PROFILE } from '../scene/tiles/catalog'
import {
  buildCourse,
  CourseError,
  FLIGHT_CEILING,
  flightCeilingAt,
  FLOOR_TOP,
  floorHeightAt,
  HOLE,
  isInCup,
  mergeCells,
  rotateY,
  slopeRise,
} from './course'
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

describe('горки и приподнятые тайлы', () => {
  // Вдоль +z: ровно → горка вверх → приподнятая прямая → горка вниз (rot 180) → лунка внизу.
  const hill = level([
    { type: 'end', cell: [0, 0], rot: 180 },
    { type: 'ramp', cell: [0, 1], rot: 0 },
    { type: 'straight-raised', cell: [0, 2], rot: 0 },
    { type: 'ramp', cell: [0, 3], rot: 180 },
    { type: 'hole-round', cell: [0, 4], rot: 0 },
  ])
  const course = buildCourse(hill, TILE_CATALOG, 0.05)
  const vertexAt = (x: number, z: number) => {
    const v = course.floorMesh.vertices
    const ys: number[] = []
    for (let i = 0; i < v.length; i += 3) {
      if (Math.abs(v[i]! - x) < 1e-6 && Math.abs(v[i + 2]! - z) < 1e-6) ys.push(v[i + 1]!)
    }
    return ys
  }

  it('slopeRise интерполирует профиль и держит края', () => {
    expect(slopeRise(RAMP_PROFILE, -0.5)).toBe(0)
    expect(slopeRise(RAMP_PROFILE, 0)).toBeCloseTo(0.25)
    expect(slopeRise(RAMP_PROFILE, 0.5)).toBeCloseTo(RAISED)
    expect(slopeRise(RAMP_PROFILE, 9)).toBeCloseTo(RAISED)
  })

  it('пол горки входит в общую сетку: на стыках общие вершины без ступенек', () => {
    // Подножие горки (z = 0,5) — на уровне ровного пола, верх (z = 1,5) — на уровне приподнятого.
    expect(vertexAt(0.5, 0.5)).toEqual([FLOOR_TOP])
    expect(vertexAt(0.5, 1.5)).toEqual([FLOOR_TOP + RAISED])
    expect(vertexAt(-0.5, 2.5)).toEqual([FLOOR_TOP + RAISED])
    expect(vertexAt(-0.5, 3.5)).toEqual([FLOOR_TOP])
  })

  it('floorHeightAt учитывает подъём тайла и поворот горки', () => {
    expect(floorHeightAt(course, 0, 0)).toBeCloseTo(FLOOR_TOP)
    expect(floorHeightAt(course, 0, 1)).toBeCloseTo(FLOOR_TOP + 0.25)
    expect(floorHeightAt(course, 0.2, 1.3)).toBeCloseTo(FLOOR_TOP + slopeRise(RAMP_PROFILE, 0.3))
    expect(floorHeightAt(course, 0, 2)).toBeCloseTo(FLOOR_TOP + RAISED)
    // Горка вниз: rot 180, у её начала (z = 2,5) пол наверху.
    expect(floorHeightAt(course, 0, 2.55)).toBeCloseTo(FLOOR_TOP + slopeRise(RAMP_PROFILE, 0.45))
    expect(floorHeightAt(course, 0, 9)).toBeNull()
  })

  it('боксы-страховка: приподнятые полы выше; под горкой боксов нет', () => {
    const raised = course.floors.find((f) => f.position[2] === 2)!
    expect(raised.position[1] + raised.size[1] / 2).toBeCloseTo(FLOOR_TOP + RAISED - 0.02)
    const ramp = course.tiles.find((t) => t.type === 'ramp')!
    expect(ramp.colliders).toEqual(TILE_CATALOG['ramp']!.colliders)
  })

  it('приподнятая лунка: проём, стакан и isInCup на своей высоте; старт на приподнятом тайле', () => {
    const up = buildCourse(
      level(
        [
          { type: 'straight-raised', cell: [0, 0], rot: 0 },
          { type: 'hole-round-raised', cell: [0, 1], rot: 0 },
        ],
        { start: { cell: [0, 0], height: 0 } },
      ),
      TILE_CATALOG,
      0.05,
    )
    expect(up.start[1]).toBeCloseTo(FLOOR_TOP + RAISED + 0.05)
    expect(up.holes[0]!.position).toEqual([0, FLOOR_TOP + RAISED, 1])
    expect(isInCup(up, [0, RAISED - 0.05, 1])).toBe(true)
    expect(isInCup(up, [0, FLOOR_TOP + RAISED + 0.05, 1])).toBe(false)
    expect(up.bounds.max[1]).toBeCloseTo(FLOOR_TOP + RAISED)
  })

  it('старт на горке — ошибка', () => {
    expect(() =>
      buildCourse(
        level([
          { type: 'ramp', cell: [0, 0], rot: 0 },
          { type: 'hole-round-raised', cell: [0, 1], rot: 0 },
        ]),
        TILE_CATALOG,
        0.05,
      ),
    ).toThrow(/старт на горке/)
  })
})

describe('трамплин и обрыв', () => {
  const course = buildCourse(
    level([
      { type: 'straight', cell: [0, 0], rot: 0 },
      { type: 'jump', cell: [0, 1], rot: 0 },
      { type: 'gap', cell: [0, 2], rot: 0 },
      { type: 'gap', cell: [1, 2], rot: 90 },
      { type: 'hole-square', cell: [0, 3], rot: 0 },
    ]),
    TILE_CATALOG,
    0.05,
  )

  it('трамплин: клин посередине клетки, по краям пол на уровне соседей, под ним бокс-страховка', () => {
    expect(floorHeightAt(course, 0, 0.5)).toBeCloseTo(FLOOR_TOP)
    expect(floorHeightAt(course, 0, 1.25)).toBeCloseTo(FLOOR_TOP + 0.084)
    expect(floorHeightAt(course, 0, 1.45)).toBeCloseTo(FLOOR_TOP)
    // Страховка ровного пола объединена с соседней прямой.
    expect(course.floors.some((f) => f.position[2] === 0.5 && f.size[2] === 2)).toBe(true)
  })

  it('обрыв: внутри проёма пола нет, вокруг — пол и боксы-страховка; поворот меняет оси проёма', () => {
    expect(floorHeightAt(course, 0, 2)).toBeNull()
    expect(floorHeightAt(course, 0.15, 2.2)).toBeNull()
    expect(floorHeightAt(course, 0.3, 2)).toBeCloseTo(FLOOR_TOP)
    expect(floorHeightAt(course, 0, 2.35)).toBeCloseTo(FLOOR_TOP)
    // rot 90: проём 0,5 по x и 0,4 по z.
    expect(floorHeightAt(course, 1.22, 2)).toBeNull()
    expect(floorHeightAt(course, 1, 2.22)).toBeCloseTo(FLOOR_TOP)
    const around = course.floors.filter((f) => Math.round(f.position[2]) === 2)
    expect(around.length).toBeGreaterThanOrEqual(8)
    for (const f of around) {
      const inX = Math.abs(f.position[0] - Math.round(f.position[0])) < 0.2 - f.size[0] / 2
      const inZ = Math.abs(f.position[2] - 2) < 0.2 - f.size[2] / 2
      expect(inX && inZ, 'бокс-страховка закрывает проём').toBe(false)
    }
  })

  it('потолок полёта: над клеткой на FLIGHT_CEILING выше её края, вне трассы его нет', () => {
    expect(flightCeilingAt(course, 0, 1)).toBeCloseTo(FLOOR_TOP + FLIGHT_CEILING)
    expect(flightCeilingAt(course, 0, 2)).toBeCloseTo(FLOOR_TOP + FLIGHT_CEILING)
    expect(flightCeilingAt(course, 5, 5)).toBeNull()
  })

  it('старт над обрывом — ошибка', () => {
    expect(() =>
      buildCourse(
        level([
          { type: 'gap', cell: [0, 0], rot: 0 },
          { type: 'hole-square', cell: [0, 1], rot: 0 },
        ]),
        TILE_CATALOG,
        0.05,
      ),
    ).toThrow(CourseError)
  })
})
