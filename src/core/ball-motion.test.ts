import { describe, expect, it } from 'vitest'
import { capFlight, followRisingFloor } from './ball-motion'

const R = 0.05
const DT = 1 / 60
/** Пол: ровный до x = 1, дальше подъём 1:2. */
const ramp = (x: number) => (x < 1 ? 0 : (x - 1) * 0.5)

describe('followRisingFloor', () => {
  it('быстрый мяч у подножия поворачивает вдоль подъёма, модуль скорости сохраняется', () => {
    const v = followRisingFloor({ x: 0.9, y: R, z: 0 }, { x: 20, y: 0, z: 0 }, R, DT, ramp)!
    expect(v).not.toBeNull()
    expect(v.y).toBeGreaterThan(0)
    expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(20)
  })

  it('на ровном полу и на медленном мяче ничего не меняет', () => {
    expect(
      followRisingFloor({ x: 0, y: R, z: 0 }, { x: 20, y: 0, z: 0 }, R, DT, () => 0),
    ).toBeNull()
    expect(followRisingFloor({ x: 0.99, y: R, z: 0 }, { x: 1, y: 0, z: 0 }, R, DT, ramp)).toBeNull()
  })

  it('мяч в воздухе, падающий мяч и ступенька круче 1:1 — без поправки', () => {
    expect(
      followRisingFloor({ x: 0.9, y: 0.2, z: 0 }, { x: 20, y: 0, z: 0 }, R, DT, ramp),
    ).toBeNull()
    expect(
      followRisingFloor({ x: 0.9, y: R, z: 0 }, { x: 20, y: -3, z: 0 }, R, DT, ramp),
    ).toBeNull()
    const step = (x: number) => (x < 1 ? 0 : 0.5)
    expect(followRisingFloor({ x: 0.9, y: R, z: 0 }, { x: 20, y: 0, z: 0 }, R, DT, step)).toBeNull()
  })

  it('вне трассы (пола нет) — без поправки', () => {
    expect(
      followRisingFloor({ x: 0, y: R, z: 0 }, { x: 20, y: 0, z: 0 }, R, DT, () => null),
    ).toBeNull()
  })
})

describe('capFlight', () => {
  const ceiling = () => 0.5

  it('мяч, который за шаг поднялся бы выше потолка, доходит только до потолка', () => {
    const v = capFlight({ x: 0, y: 0.45, z: 0 }, { x: 5, y: 6, z: 0 }, DT, ceiling)!
    expect(v.x).toBe(5)
    expect(0.45 + v.y * DT).toBeCloseTo(0.5)
  })

  it('мяч ниже потолка, падающий мяч и мяч вне трассы — без поправки', () => {
    expect(capFlight({ x: 0, y: 0.2, z: 0 }, { x: 5, y: 2, z: 0 }, DT, ceiling)).toBeNull()
    expect(capFlight({ x: 0, y: 0.6, z: 0 }, { x: 5, y: -1, z: 0 }, DT, ceiling)).toBeNull()
    expect(capFlight({ x: 0, y: 0.6, z: 0 }, { x: 5, y: 1, z: 0 }, DT, () => null)).toBeNull()
  })
})
