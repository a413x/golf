import { describe, expect, it } from 'vitest'
import { createEmitter, type GameEvents } from '../../events'
import { createCameraShake, SHAKE } from './camera-shake'

function setup(reduceMotion = false, clock?: () => number) {
  let t = 10
  const bus = createEmitter<GameEvents>()
  const shake = createCameraShake({
    bus,
    now: clock ?? (() => t),
    getReduceMotion: () => reduceMotion,
  })
  const magnitude = () => Math.hypot(...shake.getShakeOffset())
  // Первый вызов запоминает время: дальше смещение считается по шагам кадров.
  magnitude()
  /** Прожить dt секунд кадрами по 1/60 и вернуть наибольшее смещение за это время. */
  const run = (dt: number) => {
    let max = 0
    for (let left = dt; left > 1e-9; left -= 1 / 60) {
      t += Math.min(1 / 60, left)
      max = Math.max(max, magnitude())
    }
    return max
  }
  return { bus, shake, magnitude, advance: (dt: number) => (t += dt), run }
}

describe('camera shake', () => {
  it('в покое смещения нет', () => {
    const { magnitude } = setup()
    expect(magnitude()).toBe(0)
  })

  it('слабый удар не трясёт, сильный трясёт', () => {
    const { bus, magnitude, advance } = setup()
    bus.emit('shot', { power: 0.5 })
    advance(0.01)
    expect(magnitude()).toBe(0)
    bus.emit('shot', { power: 1 })
    advance(0.01)
    expect(magnitude()).toBeGreaterThan(0)
  })

  it('сильное столкновение трясёт, слабое нет', () => {
    const { bus, magnitude, advance } = setup()
    bus.emit('collision', { speed: 2, kind: 'wall' })
    advance(0.01)
    expect(magnitude()).toBe(0)
    bus.emit('collision', { speed: 12, kind: 'obstacle' })
    advance(0.01)
    expect(magnitude()).toBeGreaterThan(0)
  })

  it('тряска затухает до нуля и слабая', () => {
    const { shake, magnitude, run } = setup()
    shake.addTrauma(1)
    expect(run(0.5)).toBeLessThanOrEqual(SHAKE.maxOffset * Math.sqrt(3))
    run(SHAKE.duration + 0.5)
    expect(magnitude()).toBe(0)
  })

  it('несколько столкновений подряд не складываются', () => {
    const one = setup()
    one.shake.addTrauma(0.6)
    const single = one.run(0.5)
    const many = setup()
    many.shake.addTrauma(0.6)
    many.shake.addTrauma(0.6)
    many.shake.addTrauma(0.6)
    expect(many.run(0.5)).toBeCloseTo(single, 6)
  })

  it('огрублённый таймер с дрожанием не даёт рывков (Firefox)', () => {
    // Таймер шагами по 16 мс с дрожанием до 1 мс и иногда назад, как при защите от отслеживания.
    let real = 10
    let seed = 1
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const coarse = () => Math.round((real + (random() - 0.5) * 0.002) / 0.016) * 0.016
    const { shake, magnitude } = setup(false, coarse)
    shake.addTrauma(1)
    let prev = magnitude()
    let maxJump = 0
    for (let i = 0; i < 40; i++) {
      real += 1 / 144
      const m = magnitude()
      maxJump = Math.max(maxJump, Math.abs(m - prev))
      prev = m
    }
    // Между соседними кадрами смещение меняется не больше чем на треть максимума.
    expect(maxJump).toBeLessThan(SHAKE.maxOffset / 3)
  })

  it('«уменьшить движение» даёт нулевую тряску', () => {
    const { bus, shake, magnitude, advance } = setup(true)
    bus.emit('shot', { power: 1 })
    shake.addTrauma(1)
    advance(0.01)
    expect(magnitude()).toBe(0)
  })

  it('после dispose события не трясут', () => {
    const { bus, shake, magnitude, advance } = setup()
    shake.dispose()
    bus.emit('shot', { power: 1 })
    advance(0.01)
    expect(magnitude()).toBe(0)
  })
})
