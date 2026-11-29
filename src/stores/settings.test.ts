import { describe, expect, it } from 'vitest'
import { createSettingsStore, effectiveVolume, memoryPersist, type Settings } from './settings'

describe('settings store', () => {
  it('стартует со значений по умолчанию', () => {
    const s = createSettingsStore().getState()
    expect(s.volume).toBe(0.8)
    expect(s.muted).toBe(false)
    expect(s.reduceMotion).toBe(false)
  })

  it('читает сохранённое и чинит мусор', () => {
    const persist = memoryPersist({ volume: 7, muted: 'да' as unknown as boolean })
    const s = createSettingsStore(persist).getState()
    expect(s.volume).toBe(1)
    expect(s.muted).toBe(false)
  })

  it('сохраняет при каждом изменении', () => {
    const saved: Settings[] = []
    const store = createSettingsStore({ load: () => null, save: (v) => saved.push(v) })
    store.getState().setReduceMotion(true)
    store.getState().toggleMuted()
    store.getState().setVolume(-1)
    expect(saved).toEqual([
      { volume: 0.8, muted: false, reduceMotion: true },
      { volume: 0.8, muted: true, reduceMotion: true },
      { volume: 0, muted: true, reduceMotion: true },
    ])
  })

  it('поднятие громкости снимает mute', () => {
    const store = createSettingsStore()
    store.getState().setMuted(true)
    expect(effectiveVolume(store.getState())).toBe(0)
    store.getState().setVolume(0.5)
    expect(store.getState().muted).toBe(false)
    expect(effectiveVolume(store.getState())).toBe(0.5)
  })
})
