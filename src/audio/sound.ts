/**
 * Звук игры (F-70, F-74): обёртка над Howler с одним аудиоспрайтом.
 * Подписан на шину событий и ничего не знает о правилах игры (architecture §5, §10).
 */
import { Howl, Howler } from 'howler'
import { events as defaultBus, type Emitter, type GameEvents } from '../events'
import { collisionVolume, createRateLimiter, isUnderPar, MIX, shotVolume } from './mix'
import { SPRITE, type SoundName } from './sprite'

export interface SoundSettings {
  /** 0..1 */
  volume: number
  muted: boolean
}

export interface SoundOptions {
  /** Текущие настройки; читается при каждом проигрывании. Store настроек подключается при склейке. */
  getSettings?: () => SoundSettings
  bus?: Emitter<GameEvents>
  /** Время для ограничителя частоты; в тестах подменяется. */
  now?: () => number
}

export interface SoundSystem {
  play(name: SoundName, volume?: number): void
  /** Применить громкость и mute немедленно (например, из подписки на store настроек). */
  syncSettings(): void
  /** Разблокировать аудиоконтекст; вызывать из обработчика жеста пользователя. */
  unlock(): void
  dispose(): void
}

const DEFAULT_SETTINGS: SoundSettings = { volume: 0.8, muted: false }

function spriteMap(): Record<string, [number, number]> {
  const map: Record<string, [number, number]> = {}
  for (const [name, [start, duration]] of Object.entries(SPRITE)) map[name] = [start, duration]
  return map
}

export function createSoundSystem(options: SoundOptions = {}): SoundSystem {
  const getSettings = options.getSettings ?? (() => DEFAULT_SETTINGS)
  const bus = options.bus ?? defaultBus
  const now = options.now ?? (() => performance.now())

  const base = import.meta.env.BASE_URL
  const howl = new Howl({
    // webm/opus меньше, mp3 — запасной вариант для Safari.
    src: [`${base}sounds/sfx.webm`, `${base}sounds/sfx.mp3`],
    sprite: spriteMap(),
    preload: true,
  })

  function syncSettings() {
    const s = getSettings()
    Howler.mute(s.muted)
    Howler.volume(Math.min(1, Math.max(0, s.volume)))
  }

  function play(name: SoundName, volume = 1) {
    syncSettings()
    if (getSettings().muted || volume <= 0) return
    const id = howl.play(name)
    howl.volume(volume, id)
    howl.rate(1 + (Math.random() * 2 - 1) * MIX.rateJitter, id)
  }

  function unlock() {
    const ctx = Howler.ctx
    if (ctx && ctx.state === 'suspended') void ctx.resume()
  }

  // Howler сам разблокирует контекст на первом клике, но делаем это явно и на клавиатуре тоже.
  const gestures = ['pointerdown', 'keydown'] as const
  const onGesture = () => {
    unlock()
    for (const g of gestures) window.removeEventListener(g, onGesture, true)
  }
  for (const g of gestures) window.addEventListener(g, onGesture, true)

  const canKnock = createRateLimiter(MIX.collisionIntervalMs)
  let fanfareTimer: number | undefined

  const unsubscribe = [
    bus.on('shot', ({ power }) => play('shot', shotVolume(power))),
    bus.on('collision', ({ speed, kind }) => {
      const v = collisionVolume(speed)
      if (v > 0 && canKnock(now())) play(kind === 'wall' ? 'knockWall' : 'knockObstacle', v)
    }),
    bus.on('water', () => play('splash')),
    bus.on('outOfBounds', () => play('out', 0.8)),
    bus.on('booster', () => play('whoosh')),
    bus.on('teleport', () => play('teleport', 0.8)),
    bus.on('holed', ({ strokes, par }) => {
      play('cup')
      if (isUnderPar(strokes, par))
        fanfareTimer = window.setTimeout(() => play('fanfare', 0.7), 350)
    }),
  ]

  syncSettings()

  return {
    play,
    syncSettings,
    unlock,
    dispose() {
      unsubscribe.forEach((off) => off())
      window.clearTimeout(fanfareTimer)
      for (const g of gestures) window.removeEventListener(g, onGesture, true)
      howl.unload()
    },
  }
}
