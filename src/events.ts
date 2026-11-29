/**
 * КОНТРАКТ (тип GameEvents). Меняется только отдельным коммитом в main.
 * Игровые события для звука и эффектов: docs/architecture.md §5, §10.
 */
import type { Vec3 } from './core/math'

export interface GameEvents {
  /** Удар; power — доля от максимальной силы, 0..1. */
  shot: { power: number }
  /** Столкновение мяча; speed — относительная скорость в момент контакта. */
  collision: { speed: number; kind: 'wall' | 'obstacle' }
  water: { position: Vec3 }
  outOfBounds: Record<string, never>
  booster: Record<string, never>
  teleport: { from: Vec3; to: Vec3 }
  holed: { strokes: number; par: number }
}

type Handler<T> = (payload: T) => void

export interface Emitter<E> {
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void
  emit<K extends keyof E>(type: K, payload: E[K]): void
}

export function createEmitter<E>(): Emitter<E> {
  const handlers = new Map<keyof E, Set<Handler<never>>>()
  return {
    on(type, handler) {
      let set = handlers.get(type)
      if (!set) {
        set = new Set()
        handlers.set(type, set)
      }
      set.add(handler as Handler<never>)
      return () => set.delete(handler as Handler<never>)
    },
    emit(type, payload) {
      handlers.get(type)?.forEach((h) => (h as Handler<typeof payload>)(payload))
    },
  }
}

/** Общая шина событий игры. */
export const events = createEmitter<GameEvents>()
