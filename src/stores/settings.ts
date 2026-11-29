/**
 * Настройки игрока: громкость, mute, «уменьшить движение» (F-74, F-75, architecture §5).
 * Сохранение внедряется функцией persist, по умолчанию настройки живут в памяти.
 */
import { createStore, useStore } from 'zustand'

export interface Settings {
  /** Громкость 0..1. */
  volume: number
  muted: boolean
  reduceMotion: boolean
}

export interface SettingsActions {
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  toggleMuted(): void
  setReduceMotion(reduceMotion: boolean): void
}

export type SettingsState = Settings & SettingsActions

/** Куда сохранять настройки. load вызывается один раз при создании store, save — при каждом изменении. */
export interface SettingsPersist {
  load(): Partial<Settings> | null
  save(settings: Settings): void
}

export const defaultSettings: Settings = { volume: 0.8, muted: false, reduceMotion: false }

/** Хранение в памяти: настройки сбрасываются при перезагрузке страницы. */
export function memoryPersist(initial: Partial<Settings> | null = null): SettingsPersist {
  let saved = initial
  return {
    load: () => saved,
    save: (settings) => {
      saved = { ...settings }
    },
  }
}

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return defaultSettings.volume
  return Math.min(1, Math.max(0, v))
}

function sanitize(raw: Partial<Settings> | null): Settings {
  return {
    volume: clampVolume(raw?.volume ?? defaultSettings.volume),
    muted: typeof raw?.muted === 'boolean' ? raw.muted : defaultSettings.muted,
    reduceMotion:
      typeof raw?.reduceMotion === 'boolean' ? raw.reduceMotion : defaultSettings.reduceMotion,
  }
}

export function createSettingsStore(persist: SettingsPersist = memoryPersist()) {
  const store = createStore<SettingsState>()((set, get) => {
    const update = (patch: Partial<Settings>) => {
      set(patch)
      const { volume, muted, reduceMotion } = get()
      persist.save({ volume, muted, reduceMotion })
    }
    return {
      ...sanitize(persist.load()),
      setVolume: (volume) => {
        const v = clampVolume(volume)
        // Движение ползунка вверх с нуля логично снимает mute.
        update(v > 0 && get().muted ? { volume: v, muted: false } : { volume: v })
      },
      setMuted: (muted) => update({ muted }),
      toggleMuted: () => update({ muted: !get().muted }),
      setReduceMotion: (reduceMotion) => update({ reduceMotion }),
    }
  })
  return store
}

export type SettingsStore = ReturnType<typeof createSettingsStore>

// TODO(волна 3): заменить memoryPersist() на persist поверх core/save.ts трека B
// (поле settings в SaveV1, ключ minigolf:save), чтобы настройки переживали перезагрузку.
export const settingsStore = createSettingsStore()

export function useSettings(): SettingsState
export function useSettings<T>(selector: (s: SettingsState) => T): T
export function useSettings<T>(selector?: (s: SettingsState) => T) {
  return useStore(settingsStore, selector ?? ((s) => s as unknown as T))
}

/** Итоговая громкость с учётом mute: для audio/sound.ts. */
export function effectiveVolume(s: Settings): number {
  return s.muted ? 0 : s.volume
}
