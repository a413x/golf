import { describe, expect, it } from 'vitest'
import type { TileDef } from './colliders'
import { FLOOR_TOP, KILL_Y } from './course'
import type { Level } from './level-schema'
import {
  ballPathHitsWater,
  isBallInWater,
  validateWater,
  WATER_SENSOR_BOTTOM,
  WATER_SURFACE_Y,
  waterBounds,
  waterCells,
  waterRect,
  waterOuterEdges,
  waterSensor,
  waterVisualCells,
} from './water'

const R = 0.05
const pond = { from: [1, 2] as const, to: [3, 1] as const }

describe('water geometry', () => {
  it('углы from/to упорядочиваются', () => {
    expect(waterRect(pond)).toEqual({ x0: 1, z0: 1, x1: 3, z1: 2 })
    expect(waterCells(pond)).toHaveLength(6)
  })

  it('границы зоны — края клеток', () => {
    expect(waterBounds(pond)).toEqual({ minX: 0.5, maxX: 3.5, minZ: 0.5, maxZ: 2.5 })
  })

  it('поверхность ниже пола, сенсор ниже аута', () => {
    expect(WATER_SURFACE_Y).toBeGreaterThan(0)
    expect(WATER_SURFACE_Y + 0.01).toBeLessThan(FLOOR_TOP)
    expect(WATER_SENSOR_BOTTOM).toBeLessThan(KILL_Y)
    const s = waterSensor(pond)
    expect(s.position[1] + s.size[1] / 2).toBeCloseTo(WATER_SURFACE_Y)
    expect(s.position[1] - s.size[1] / 2).toBeCloseTo(WATER_SENSOR_BOTTOM)
    expect(s.size[0]).toBe(3)
    expect(s.size[2]).toBe(2)
  })

  it('мяч на полу рядом с водой и над ней не тонет', () => {
    const onFloor = FLOOR_TOP + R
    expect(isBallInWater(pond, [2, onFloor, 1.5], R)).toBe(false)
    expect(isBallInWater(pond, [0.4, 0, 1.5], R)).toBe(false)
  })

  it('мяч ниже поверхности над зоной тонет', () => {
    expect(isBallInWater(pond, [2, WATER_SURFACE_Y, 1.5], R)).toBe(true)
    expect(isBallInWater(pond, [0.5, -0.5, 2.5], R)).toBe(true)
  })

  it('быстрый мяч, проскочивший угол зоны за шаг, ловится', () => {
    // Точки до и после шага вне зоны, а путь режет её угол.
    const from = [0.3, 0, 1.4] as const
    const to = [0.7, 0, 0.3] as const
    expect(isBallInWater(pond, from, R)).toBe(false)
    expect(isBallInWater(pond, to, R)).toBe(false)
    expect(ballPathHitsWater(pond, from, to, R)).toBe(true)
  })

  it('мяч, перелетевший воду выше поверхности, не ловится', () => {
    expect(ballPathHitsWater(pond, [0, 0.2, 1.5], [4, 0.15, 1.5], R)).toBe(false)
  })

  it('мяч, упавший сверху на большой скорости, ловится', () => {
    expect(ballPathHitsWater(pond, [2, 0.3, 1.5], [2, -0.9, 1.5], R)).toBe(true)
  })
})

describe('validateWater', () => {
  const catalog: Record<string, TileDef> = {
    straight: { model: '', colliders: [] },
    gap: { model: '', colliders: [], floor: 'none' },
    hole: { model: '', colliders: [], hole: { position: [0, 0, 0] } },
  }
  const level = (elements: Level['elements']): Level => ({
    version: 1,
    id: 't',
    name: 't',
    par: 2,
    start: { cell: [0, 0], height: 0 },
    tiles: [
      { type: 'straight', cell: [0, 0], rot: 0 },
      { type: 'gap', cell: [0, 1], rot: 0 },
      { type: 'hole', cell: [0, 2], rot: 0 },
    ],
    elements,
  })

  it('вода рядом с трассой и под тайлом без пола — без замечаний', () => {
    const l = level([
      { kind: 'water', from: [1, 0], to: [2, 2] },
      { kind: 'water', from: [0, 1], to: [0, 1] },
    ])
    expect(validateWater(l, catalog)).toEqual([])
  })

  it('вода на старте, на лунке и под полом — ошибки', () => {
    const problems = validateWater(level([{ kind: 'water', from: [0, 0], to: [0, 2] }]), catalog)
    expect(problems.some((p) => p.includes('старт'))).toBe(true)
    expect(problems.some((p) => p.includes('лунку'))).toBe(true)
    expect(problems.some((p) => p.includes('«straight»'))).toBe(true)
  })

  it('слишком большая или далёкая вода — ошибка', () => {
    expect(
      validateWater(level([{ kind: 'water', from: [5, 0], to: [5, 0] }]), catalog),
    ).toHaveLength(1)
    const big = validateWater(level([{ kind: 'water', from: [1, -20], to: [3, 20] }]), catalog)
    expect(big.some((p) => p.includes('клеток'))).toBe(true)
    expect(big.some((p) => p.includes('за пределы'))).toBe(true)
  })
})

describe('waterVisualCells и waterOuterEdges', () => {
  const waters = [
    { from: [1, 0], to: [1, 2] },
    { from: [2, 0], to: [2, 0] },
  ] as const

  it('объединяет зоны и добавляет соседние тайлы с неполным полом', () => {
    const cells = waterVisualCells(waters as never, [
      { cell: [0, 1], partialFloor: true }, // рядом с водой
      { cell: [0, 3], partialFloor: true }, // касается воды только углом
      { cell: [0, 5], partialFloor: true }, // далеко
      { cell: [0, 0], partialFloor: false }, // полный пол
    ])
    const keys = cells.map(([x, z]) => `${x},${z}`).sort()
    expect(keys).toEqual(['0,1', '1,0', '1,1', '1,2', '2,0'])
  })

  it('стенки только на внешнем крае: между соседними клетками стенок нет', () => {
    const edges = waterOuterEdges([
      [0, 0],
      [1, 0],
    ])
    // Два квадрата в ряд: 6 внешних сторон, общая сторона не считается.
    expect(edges).toHaveLength(6)
    expect(edges.some((e) => e.cell[0] === 0 && e.side === 'x+')).toBe(false)
    expect(edges.some((e) => e.cell[0] === 1 && e.side === 'x-')).toBe(false)
  })
})
