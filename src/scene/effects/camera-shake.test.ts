import { describe, expect, it } from 'vitest'
import { createEmitter, type GameEvents } from '../../events'
import { createCameraShake, SHAKE } from './camera-shake'

function setup(reduceMotion = false) {
  let t = 10
  const bus = createEmitter<GameEvents>()
  const shake = createCameraShake({ bus, now: () => t, getReduceMotion: () => reduceMotion })
  const magnitude = () => Math.hypot(...shake.getShakeOffset())
  return { bus, shake, magnitude, advance: (dt: number) => (t += dt) }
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
    const { shake, magnitude, advance } = setup()
    shake.addTrauma(1)
    let max = 0
    for (let i = 0; i < 30; i++) {
      advance(1 / 60)
      max = Math.max(max, magnitude())
    }
    expect(max).toBeLessThanOrEqual(SHAKE.maxOffset * Math.sqrt(3))
    advance(SHAKE.duration)
    expect(magnitude()).toBe(0)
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
