/**
 * Тряска камеры (F-72, F-75): затухающее шумовое смещение после сильного удара или столкновения.
 * Камеру не трогает: FollowCamera каждый кадр прибавляет getShakeOffset() к своей позиции.
 * Чистый TS без three, подписывается на шину событий.
 */
import type { Vec3 } from '../../core/math'
import { events as defaultBus, type Emitter, type GameEvents } from '../../events'

export const SHAKE = {
  /** Удар сильнее этой доли силы трясёт камеру (architecture §10). */
  shotPowerThreshold: 0.8,
  /** Столкновение быстрее этой скорости (м/с) трясёт камеру. */
  collisionSpeedThreshold: 5,
  /** Скорость столкновения, дающая максимальную тряску. */
  collisionFullSpeed: 12,
  /** Наибольшая тряска (trauma), которую даёт одно событие. Тряска «короткая и слабая». */
  shotTrauma: 0.45,
  collisionTrauma: 0.6,
  /**
   * Смещение при trauma = 1, метры. Было 0,25 — при тайле 1 м и камере в 4 м это слишком сильно
   * (F-72: «короткая и слабая»).
   */
  maxOffset: 0.08,
  /** Время полного затухания от trauma = 1, секунды. */
  duration: 0.45,
  /** Частота шума, Гц. */
  frequency: 22,
  /**
   * Наибольший шаг собственных часов тряски за кадр, с. Таймер браузера бывает огрублён
   * и с дрожанием (Firefox), а вкладка может спать: тряска не должна прыгать по фазе шума.
   */
  maxFrameDt: 1 / 20,
  /** Сглаживание выхода, 1/с: смещение камеры не скачет, даже если шум сменился резко. */
  smoothing: 20,
} as const

export interface ShakeOptions {
  /** true — «уменьшить движение»: тряска всегда нулевая. Store настроек подключается при склейке. */
  getReduceMotion?: () => boolean
  bus?: Emitter<GameEvents>
  /** Время в секундах; в тестах подменяется. */
  now?: () => number
}

export interface CameraShake {
  /** Добавить тряску 0..1 (суммируется, но не выше 1). */
  addTrauma(amount: number): void
  /** Смещение камеры на текущий момент. Вызывать каждый кадр. */
  getShakeOffset(): Vec3
  dispose(): void
}

const ZERO: Vec3 = [0, 0, 0]

/** Гладкий псевдошум: сумма синусов с несоизмеримыми частотами, примерно в -1..1. */
function smoothNoise(t: number, seed: number): number {
  return (
    0.5 * Math.sin(t * 1.0 + seed) +
    0.3 * Math.sin(t * 2.317 + seed * 1.7) +
    0.2 * Math.sin(t * 4.123 + seed * 2.9)
  )
}

export function createCameraShake(options: ShakeOptions = {}): CameraShake {
  const getReduceMotion = options.getReduceMotion ?? (() => false)
  const now = options.now ?? (() => performance.now() / 1000)
  const bus = options.bus ?? defaultBus

  /** Сила тряски 0..1, затухает по собственным часам. */
  let trauma = 0
  /** Собственные часы тряски: идут шагами не больше maxFrameDt, не назад. */
  let clock = 0
  let lastNow: number | null = null
  /** Сглаженное смещение, которое отдаётся камере. */
  let offset: [number, number, number] = [0, 0, 0]

  /** Новое событие не складывается с текущей тряской: берётся наибольшая. */
  function addTrauma(amount: number) {
    if (getReduceMotion()) return
    trauma = Math.min(1, Math.max(trauma, amount))
  }

  function getShakeOffset(): Vec3 {
    const t = now()
    const dt = lastNow === null ? 0 : Math.min(Math.max(t - lastNow, 0), SHAKE.maxFrameDt)
    lastNow = t
    if (getReduceMotion()) {
      trauma = 0
      offset = [0, 0, 0]
      return ZERO
    }
    clock += dt
    trauma = Math.max(0, trauma - dt / SHAKE.duration)

    // Квадрат даёт мягкое начало затухания и резкий конец.
    const amp = SHAKE.maxOffset * trauma * trauma
    const p = clock * SHAKE.frequency
    const target = [
      amp * smoothNoise(p, 0.1),
      amp * smoothNoise(p, 11.3),
      amp * smoothNoise(p, 23.7),
    ]
    const k = 1 - Math.exp(-SHAKE.smoothing * dt)
    offset = [
      offset[0] + (target[0]! - offset[0]) * k,
      offset[1] + (target[1]! - offset[1]) * k,
      offset[2] + (target[2]! - offset[2]) * k,
    ]
    if (trauma === 0 && Math.hypot(...offset) < 1e-4) {
      offset = [0, 0, 0]
      return ZERO
    }
    return offset
  }

  const unsubscribe = [
    bus.on('shot', ({ power }) => {
      if (power <= SHAKE.shotPowerThreshold) return
      const k = (power - SHAKE.shotPowerThreshold) / (1 - SHAKE.shotPowerThreshold)
      addTrauma(SHAKE.shotTrauma * Math.min(1, 0.4 + 0.6 * k))
    }),
    bus.on('collision', ({ speed }) => {
      if (!(speed > SHAKE.collisionSpeedThreshold)) return
      const k =
        (speed - SHAKE.collisionSpeedThreshold) /
        (SHAKE.collisionFullSpeed - SHAKE.collisionSpeedThreshold)
      addTrauma(SHAKE.collisionTrauma * Math.min(1, 0.3 + 0.7 * k))
    }),
  ]

  return {
    addTrauma,
    getShakeOffset,
    dispose() {
      unsubscribe.forEach((off) => off())
      trauma = 0
      offset = [0, 0, 0]
    },
  }
}

let shared: CameraShake | null = null

/**
 * Общая тряска игры на шине `events`. Флаг «уменьшить движение» внедряется через
 * setShakeReduceMotion при склейке со store настроек.
 */
let reduceMotionGetter: () => boolean = () => false

export function setShakeReduceMotion(getter: () => boolean) {
  reduceMotionGetter = getter
}

function sharedShake(): CameraShake {
  shared ??= createCameraShake({ getReduceMotion: () => reduceMotionGetter() })
  return shared
}

/** Смещение камеры от общей тряски на этом кадре. */
export function getShakeOffset(): Vec3 {
  return sharedShake().getShakeOffset()
}

/** Подписать общую тряску на шину заранее (иначе она подпишется при первом getShakeOffset). */
export function initCameraShake() {
  sharedShake()
}
