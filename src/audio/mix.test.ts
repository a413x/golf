import { describe, expect, it } from 'vitest'
import { collisionVolume, createRateLimiter, isUnderPar, MIX, shotVolume } from './mix'

describe('mix', () => {
  it('громкость удара растёт с силой и ограничена', () => {
    expect(shotVolume(0)).toBe(MIX.shotMin)
    expect(shotVolume(1)).toBe(MIX.shotMax)
    expect(shotVolume(0.5)).toBeGreaterThan(shotVolume(0.2))
    expect(shotVolume(5)).toBe(MIX.shotMax)
    expect(shotVolume(-1)).toBe(MIX.shotMin)
  })

  it('медленные касания не звучат, быстрые громче', () => {
    expect(collisionVolume(0.1)).toBe(0)
    expect(collisionVolume(Number.NaN)).toBe(0)
    expect(collisionVolume(2)).toBeGreaterThan(0)
    expect(collisionVolume(6)).toBeGreaterThan(collisionVolume(2))
    expect(collisionVolume(100)).toBe(1)
  })

  it('ограничитель частоты пропускает не чаще интервала', () => {
    const allow = createRateLimiter(70)
    expect(allow(0)).toBe(true)
    expect(allow(10)).toBe(false)
    expect(allow(69)).toBe(false)
    expect(allow(70)).toBe(true)
    expect(allow(100)).toBe(false)
  })

  it('фанфара только под пар', () => {
    expect(isUnderPar(2, 3)).toBe(true)
    expect(isUnderPar(3, 3)).toBe(false)
    expect(isUnderPar(4, 3)).toBe(false)
  })
})
