import { describe, expect, it, vi } from 'vitest'
import { createEmitter } from './events'

describe('createEmitter', () => {
  it('доставляет событие подписчикам и отписывает их', () => {
    const bus = createEmitter<{ ping: { n: number } }>()
    const handler = vi.fn()
    const off = bus.on('ping', handler)
    bus.emit('ping', { n: 1 })
    off()
    bus.emit('ping', { n: 2 })
    expect(handler).toHaveBeenCalledExactlyOnceWith({ n: 1 })
  })
})
