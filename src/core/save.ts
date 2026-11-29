/**
 * Сохранение в localStorage: docs/architecture.md §11, F-60 – F-62.
 *
 * Чистые функции меняют объект SaveV1, а createSaveStorage читает и пишет его в хранилище.
 * Хранилище передаётся параметром: тесты не трогают глобальный localStorage.
 * Любая ошибка хранилища (нет доступа, квота, приватный режим) не роняет игру: данные
 * остаются в памяти до конца сессии.
 */
import { z } from 'zod'

export const SAVE_KEY = 'minigolf:save'

export const SettingsSchema = z.object({
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  reduceMotion: z.boolean(),
})

export const RunSchema = z.object({
  /** Индекс лунки, которую предстоит играть. Равен числу пройденных лунок. */
  levelIndex: z.number().int().nonnegative(),
  holeScores: z.array(z.number().int().positive()),
})

export const SaveV1Schema = z.object({
  version: z.literal(1),
  /** Незаконченная партия. */
  run: RunSchema.nullable(),
  /** id уровня → лучший счёт. */
  bestByLevel: z.record(z.string(), z.number().int().positive()),
  /** Лучшая сумма партии. */
  bestRun: z.number().int().positive().nullable(),
  /** Хеш списка id уровней, на котором получены run и bestRun. */
  levelsHash: z.string().nullable(),
  settings: SettingsSchema,
})

export type Settings = z.infer<typeof SettingsSchema>
export type SavedRun = z.infer<typeof RunSchema>
export type SaveV1 = z.infer<typeof SaveV1Schema>

export const DEFAULT_SETTINGS: Settings = { volume: 0.8, muted: false, reduceMotion: false }

export function defaultSave(): SaveV1 {
  return {
    version: 1,
    run: null,
    bestByLevel: {},
    bestRun: null,
    levelsHash: null,
    settings: { ...DEFAULT_SETTINGS },
  }
}

/** Разбор сырой строки. Битый JSON, чужая схема или неизвестная версия → значения по умолчанию. */
export function parseSave(raw: string | null): SaveV1 {
  if (raw === null) return defaultSave()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return defaultSave()
  }
  const result = SaveV1Schema.safeParse(data)
  return result.success ? result.data : defaultSave()
}

/** Хеш упорядоченного списка id уровней (FNV-1a, 32 бита). */
export function levelsHash(ids: readonly string[]): string {
  let h = 0x811c9dc5
  for (const ch of ids.join('\n')) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * Привязать сохранение к текущему набору уровней. Если набор изменился, незаконченная партия
 * и лучший результат партии теряют смысл и сбрасываются. Рекорды лунок привязаны к id и остаются.
 */
export function reconcileLevels(save: SaveV1, hash: string): SaveV1 {
  if (save.levelsHash === hash) return save
  return { ...save, run: null, bestRun: null, levelsHash: hash }
}

export function withRun(save: SaveV1, run: SavedRun | null): SaveV1 {
  return { ...save, run }
}

export function withSettings(save: SaveV1, settings: Settings): SaveV1 {
  return { ...save, settings: { ...settings } }
}

export interface BestUpdate {
  save: SaveV1
  isNewBest: boolean
}

export function recordHoleBest(save: SaveV1, levelId: string, score: number): BestUpdate {
  const prev = save.bestByLevel[levelId]
  if (prev !== undefined && prev <= score) return { save, isNewBest: false }
  return {
    save: { ...save, bestByLevel: { ...save.bestByLevel, [levelId]: score } },
    isNewBest: true,
  }
}

export function recordRunBest(save: SaveV1, total: number): BestUpdate {
  if (save.bestRun !== null && save.bestRun <= total) return { save, isNewBest: false }
  return { save: { ...save, bestRun: total }, isNewBest: true }
}

/** Минимум от Storage, который нужен сохранению. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export interface SaveStorage {
  read(): SaveV1
  write(save: SaveV1): void
}

function browserStorage(): StorageLike | null {
  // Само обращение к localStorage бросает SecurityError при запрещённых cookie.
  return globalThis.localStorage ?? null
}

/**
 * Обёртка над хранилищем. Хранилище читается один раз, дальше копия живёт в памяти, а каждая
 * запись дублируется в хранилище, если оно доступно.
 */
export function createSaveStorage(
  getStorage: () => StorageLike | null | undefined = browserStorage,
): SaveStorage {
  let memory: SaveV1 | null = null
  const storage = (): StorageLike | null => {
    try {
      return getStorage() ?? null
    } catch {
      return null
    }
  }
  return {
    read() {
      // В пределах сессии память — самая свежая копия: запись в хранилище могла не пройти.
      if (memory) return structuredClone(memory)
      try {
        memory = parseSave(storage()?.getItem(SAVE_KEY) ?? null)
      } catch {
        memory = defaultSave()
      }
      return structuredClone(memory)
    },
    write(save) {
      memory = structuredClone(save)
      try {
        storage()?.setItem(SAVE_KEY, JSON.stringify(save))
      } catch {
        // квота или запрет записи: работаем в памяти
      }
    },
  }
}

/** Настройки для stores/settings.ts. */
export function readSettings(storage: SaveStorage): Settings {
  return storage.read().settings
}

/** Записать настройки, не трогая остальное сохранение. */
export function writeSettings(storage: SaveStorage, settings: Settings): void {
  storage.write(withSettings(storage.read(), settings))
}

/**
 * Общий экземпляр для игры. Партия, рекорды и настройки лежат в одной записи, поэтому
 * stores/game.ts и stores/settings.ts должны писать через один экземпляр, иначе затрут друг друга.
 */
export const saveStorage: SaveStorage = createSaveStorage()
