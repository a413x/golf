import { describe, expect, it } from 'vitest'
import { TRAIL, trailFactor } from './trail-logic'

describe('trailFactor', () => {
  it('нет следа ниже порога, полный выше', () => {
    expect(trailFactor(0)).toBe(0)
    expect(trailFactor(TRAIL.minSpeed)).toBe(0)
    expect(trailFactor(TRAIL.fullSpeed)).toBe(1)
    expect(trailFactor(100)).toBe(1)
    const mid = trailFactor((TRAIL.minSpeed + TRAIL.fullSpeed) / 2)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
  })
})
