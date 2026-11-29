import { describe, expect, it } from 'vitest'
import { ParticlePool } from './particle-pool'
import { CONFETTI, SPLASH } from './presets'

describe('ParticlePool', () => {
  it('рождает частицы пресета в точке и не выходит за ёмкость', () => {
    const pool = new ParticlePool(50)
    expect(pool.emit(SPLASH, [1, 2, 3])).toBe(SPLASH.count)
    expect(pool.count).toBe(SPLASH.count)
    expect(pool.position[1]).toBe(2)
    pool.emit(SPLASH, [0, 0, 0])
    expect(pool.count).toBe(50)
  })

  it('частицы падают под гравитацией и умирают по окончании жизни', () => {
    const pool = new ParticlePool(100)
    pool.emit(SPLASH, [0, 0, 0])
    for (let i = 0; i < 30; i++) pool.update(1 / 60)
    expect(pool.count).toBe(SPLASH.count)
    for (let i = 0; i < 120; i++) pool.update(1 / 60)
    expect(pool.count).toBe(0)
  })

  it('живые частицы остаются в начале массивов после удаления', () => {
    let k = 0
    const pool = new ParticlePool(10, () => (k = (k + 0.37) % 1))
    pool.emit({ ...SPLASH, count: 10, life: [0.1, 2] }, [0, 0, 0])
    pool.update(1)
    expect(pool.count).toBeGreaterThan(0)
    expect(pool.count).toBeLessThan(10)
    for (let i = 0; i < pool.count; i++) expect(pool.life[i]).toBeGreaterThan(1)
  })

  it('конфетти не проваливается ниже пола', () => {
    const pool = new ParticlePool(200)
    pool.emit(CONFETTI, [0, 1, 0])
    for (let i = 0; i < 100; i++) pool.update(1 / 60)
    for (let i = 0; i < pool.count; i++) expect(pool.position[i * 3 + 1]).toBeGreaterThanOrEqual(1)
  })
})
