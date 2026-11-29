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
  /** Смещение при trauma = 1, метры. */
  maxOffset: 0.25,
  /** Время полного затухания от trauma = 1, секунды. */
  duration: 0.45,
  /** Частота шума, Гц. */
  frequency: 22,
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

  let trauma = 0
  let traumaTime = 0

  function current(t: number): number {
    return Math.max(0, trauma - (t - traumaTime) / SHAKE.duration)
  }

  function addTrauma(amount: number) {
    if (getReduceMotion()) return
    const t = now()
    trauma = Math.min(1, current(t) + Math.max(0, amount))
    traumaTime = t
  }

  function getShakeOffset(): Vec3 {
    if (getReduceMotion()) return ZERO
    const t = now()
    const k = current(t)
    if (k <= 0) return ZERO
    // Квадрат даёт мягкое начало затухания и резкий конец.
    const amp = SHAKE.maxOffset * k * k
    const p = t * SHAKE.frequency
    return [amp * smoothNoise(p, 0.1), amp * smoothNoise(p, 11.3), amp * smoothNoise(p, 23.7)]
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
