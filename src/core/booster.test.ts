import { describe, expect, it } from 'vitest'
import { TILE_CATALOG } from '../scene/tiles/catalog'
import {
  boosterDirection,
  boosterZone,
  BOOSTER_KICK,
  boostVelocity,
  inBoosterZone,
  validateBoosters,
} from './booster'
import { buildCourse, FLOOR_TOP } from './course'
import { LevelSchema, type Level } from './level-schema'
import { levelFiles } from './levels'

const R = 0.05
const ZERO = { x: 0, y: 0, z: 0 }

describe('boosterDirection', () => {
  it('dir как rot тайлов: 0 → +z, 90 → +x, 180 → −z, 270 → −x', () => {
    const d = (dir: 0 | 90 | 180 | 270) => boosterDirection(dir).map((v) => Math.round(v))
    expect(d(0)).toEqual([0, 0, 1])
    expect(d(90)).toEqual([1, 0, 0])
    expect(d(180)).toEqual([0, 0, -1])
    expect(d(270)).toEqual([-1, 0, 0])
  })
})

describe('boostVelocity', () => {
  const dir = boosterDirection(0)

  it('разгоняет медленный мяч до targetSpeed вдоль направления', () => {
    const r = boostVelocity({ x: 0, y: 0, z: 1 }, ZERO, dir, 4, R)
    expect(r.boosted).toBe(true)
    expect(r.linvel.z).toBeCloseTo(4)
  })

  it('не тормозит мяч быстрее targetSpeed', () => {
    const v = { x: 0.3, y: 0, z: 7 }
    const r = boostVelocity(v, ZERO, dir, 4, R)
    expect(r.boosted).toBe(false)
    expect(r.linvel).toBe(v)
  })

  it('мяч, катящийся против бустера, разворачивается до targetSpeed', () => {
    const r = boostVelocity({ x: 0, y: 0, z: -2 }, ZERO, dir, 4, R)
    expect(r.linvel.z).toBeCloseTo(4)
  })

  it('толчок при въезде ускоряет и быстрый мяч, а медленный всё равно доводит до target', () => {
    const fast = boostVelocity({ x: 0, y: 0, z: 7 }, ZERO, dir, 4, R, BOOSTER_KICK)
    expect(fast.boosted).toBe(true)
    expect(fast.linvel.z).toBeCloseTo(7 + BOOSTER_KICK)
    const slow = boostVelocity({ x: 0, y: 0, z: 1 }, ZERO, dir, 4, R, BOOSTER_KICK)
    expect(slow.linvel.z).toBeCloseTo(4)
    // Без толчка (следующие шаги в зоне) быстрый мяч не меняется.
    expect(boostVelocity({ x: 0, y: 0, z: 7 }, ZERO, dir, 4, R).boosted).toBe(false)
  })

  it('поперечную и вертикальную скорость не трогает', () => {
    const r = boostVelocity({ x: 0.5, y: -0.2, z: 1 }, ZERO, dir, 4, R)
    expect(r.linvel.x).toBe(0.5)
    expect(r.linvel.y).toBe(-0.2)
  })

  it('результат не зависит от числа шагов в зоне', () => {
    let once = boostVelocity({ x: 0, y: 0, z: 0.5 }, ZERO, dir, 4, R)
    let many = once
    for (let i = 0; i < 10; i++) many = boostVelocity(many.linvel, many.angvel, dir, 4, R)
    expect(many.linvel).toEqual(once.linvel)
    expect(many.angvel).toEqual(once.angvel)
    once = boostVelocity({ x: 0, y: 0, z: 0 }, ZERO, dir, 4, R)
    expect(once.linvel.z).toBeCloseTo(4)
  })

  it('добавляет вращение качения без проскальзывания: ω = ŷ × v / r', () => {
    const r = boostVelocity(ZERO, ZERO, boosterDirection(90), 3, R)
    expect(r.linvel.x).toBeCloseTo(3)
    // ŷ × (3, 0, 0) = (0, 0, −3)
    expect(r.angvel.x).toBeCloseTo(0)
    expect(r.angvel.z).toBeCloseTo(-3 / R)
    const z = boostVelocity(ZERO, ZERO, dir, 3, R)
    expect(z.angvel.x).toBeCloseTo(3 / R)
  })
})

const level = (extra: Partial<Level>): Level =>
  LevelSchema.parse({
    version: 1,
    id: 'test',
    name: 'Тест',
    par: 2,
    start: { cell: [0, 0] },
    tiles: [
      { type: 'end', cell: [0, 0], rot: 180 },
      { type: 'straight', cell: [0, 1] },
      { type: 'ramp', cell: [0, 2] },
      { type: 'hole-round-raised', cell: [0, 3] },
    ],
    ...extra,
  })

describe('boosterZone', () => {
  it('бокс над полом клетки, вытянут вдоль направления', () => {
    const l = level({})
    const course = buildCourse(l, TILE_CATALOG, R)
    const zone = boosterZone(
      { kind: 'booster', cell: [0, 1], dir: 90, targetSpeed: 3 },
      course.tiles,
    )
    expect(zone.position[0]).toBe(0)
    expect(zone.position[2]).toBe(1)
    expect(zone.position[1] - zone.size[1] / 2).toBeCloseTo(FLOOR_TOP)
    expect(zone.size[0]).toBeGreaterThan(zone.size[2])
    expect(inBoosterZone(zone, [0.3, FLOOR_TOP + R, 1.2])).toBe(true)
    expect(inBoosterZone(zone, [0, FLOOR_TOP + R, 1.6])).toBe(false)
    expect(inBoosterZone(zone, [0, FLOOR_TOP + 0.5, 1])).toBe(false)
    // С радиусом — как сенсор: шар касается зоны краем.
    expect(inBoosterZone(zone, [0, FLOOR_TOP + R, 1.44], R)).toBe(true)
    expect(inBoosterZone(zone, [0, FLOOR_TOP + R, 1.46], R)).toBe(false)
  })
})

describe('validateBoosters', () => {
  const booster = (cell: [number, number]) =>
    ({ kind: 'booster', cell, dir: 0, targetSpeed: 3 }) as const

  it('бустер на ровной прямой — без ошибок', () => {
    expect(validateBoosters(level({ elements: [booster([0, 1])] }), TILE_CATALOG)).toEqual([])
  })

  it.each([
    [[0, 0], 'на старте'],
    [[0, 2], 'на горке'],
    [[0, 3], 'на лунке'],
    [[5, 5], 'нет тайла'],
  ] as const)('бустер в %j: %s', (cell, error) => {
    const errors = validateBoosters(level({ elements: [booster([...cell])] }), TILE_CATALOG)
    expect(errors.join('; ')).toContain(error)
  })

  it.each(levelFiles)('%s: бустеры стоят правильно', (_, data) => {
    expect(validateBoosters(LevelSchema.parse(data), TILE_CATALOG)).toEqual([])
  })
})
