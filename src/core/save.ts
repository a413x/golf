/**
 * Сохранение в localStorage: docs/architecture.md §11, F-60 – F-62.
 *
 * Чистые функции меняют объект SaveV2, а createSaveStorage читает и пишет его в хранилище.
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

/** Первая версия: один набор лунок. Читается только для переноса в SaveV2. */
export const SaveV1Schema = z.object({
  version: z.literal(1),
  run: RunSchema.nullable(),
  bestByLevel: z.record(z.string(), z.number().int().positive()),
  bestRun: z.number().int().positive().nullable(),
  levelsHash: z.string().nullable(),
  settings: SettingsSchema,
})

/**
 * Вторая версия: несколько наборов лунок («уровней»). Партия и лучший результат — у каждого набора
 * свои; пройденные наборы открывают следующие.
 */
export const SaveV2Schema = z.object({
  version: z.literal(2),
  /** id набора → незаконченная партия. */
  runs: z.record(z.string(), RunSchema),
  /** id лунки → лучший счёт. id лунок уникальны во всей игре. */
  bestByLevel: z.record(z.string(), z.number().int().positive()),
  /** id набора → лучшая сумма партии. */
  bestRunBySet: z.record(z.string(), z.number().int().positive()),
  /** id наборов, сыгранных до конца хотя бы раз: открывают следующий набор. */
  completedSets: z.array(z.string()),
  /** id набора → хеш списка id его лунок, на котором получены runs и bestRunBySet. */
  setHashes: z.record(z.string(), z.string()),
  settings: SettingsSchema,
})

export type Settings = z.infer<typeof SettingsSchema>
export type SavedRun = z.infer<typeof RunSchema>
export type SaveV1 = z.infer<typeof SaveV1Schema>
export type SaveV2 = z.infer<typeof SaveV2Schema>

export const DEFAULT_SETTINGS: Settings = { volume: 0.8, muted: false, reduceMotion: false }

/**
 * Данные первой версии до привязки к набору лежат под этим ключом; reconcileSets переносит их
 * в набор с тем же хешем лунок (это первый набор: лунки первой версии в него и переехали).
 */
export const LEGACY_SET = '__v1__'

export function defaultSave(): SaveV2 {
  return {
    version: 2,
    runs: {},
    bestByLevel: {},
    bestRunBySet: {},
    completedSets: [],
    setHashes: {},
    settings: { ...DEFAULT_SETTINGS },
  }
}

/** Перенос первой версии: партия и рекорд — под LEGACY_SET до сверки с наборами. */
export function migrateV1(v1: SaveV1): SaveV2 {
  const save = defaultSave()
  save.bestByLevel = { ...v1.bestByLevel }
  save.settings = { ...v1.settings }
  if (v1.levelsHash !== null) {
    save.setHashes[LEGACY_SET] = v1.levelsHash
    if (v1.run) save.runs[LEGACY_SET] = v1.run
    if (v1.bestRun !== null) {
      save.bestRunBySet[LEGACY_SET] = v1.bestRun
      // Лучший результат партии есть только у сыгранной до конца партии.
      save.completedSets.push(LEGACY_SET)
    }
  }
  return save
}

/** Разбор сырой строки. Битый JSON, чужая схема или неизвестная версия → значения по умолчанию. */
export function parseSave(raw: string | null): SaveV2 {
  if (raw === null) return defaultSave()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return defaultSave()
  }
  const v2 = SaveV2Schema.safeParse(data)
  if (v2.success) return v2.data
  const v1 = SaveV1Schema.safeParse(data)
  return v1.success ? migrateV1(v1.data) : defaultSave()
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

const omit = <T>(rec: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _, ...rest } = rec
  return rest
}

/**
 * Привязать сохранение к текущим наборам лунок. Данные первой версии переезжают в набор с тем же
 * хешем. Если лунки набора изменились, его незаконченная партия и лучший результат теряют смысл
 * и сбрасываются; рекорды лунок (по id) и пройденность набора остаются. Наборы с прежними id
 * (`RENAMED_SETS`) сначала переезжают под новые.
 */
/** Прежние id наборов → нынешние: наборы назывались «easy» и «hard», теперь по номерам. */
export const RENAMED_SETS: Readonly<Record<string, string>> = { easy: '1', hard: '2' }

/** Перенести данные набора под новый id, если под новым ещё ничего нет. */
function renameSet(save: SaveV2, from: string, to: string): SaveV2 {
  const known =
    from in save.setHashes ||
    from in save.runs ||
    from in save.bestRunBySet ||
    save.completedSets.includes(from)
  if (!known || to in save.setHashes) return save
  const move = <T>(rec: Record<string, T>): Record<string, T> =>
    from in rec ? { ...omit(rec, from), [to]: rec[from]! } : rec
  return {
    ...save,
    runs: move(save.runs),
    bestRunBySet: move(save.bestRunBySet),
    setHashes: move(save.setHashes),
    completedSets: save.completedSets.map((id) => (id === from ? to : id)),
  }
}

export function reconcileSets(save: SaveV2, sets: readonly { id: string; hash: string }[]): SaveV2 {
  let next = save
  for (const [from, to] of Object.entries(RENAMED_SETS))
    if (sets.some((s) => s.id === to)) next = renameSet(next, from, to)
  const legacyHash = save.setHashes[LEGACY_SET]
  if (legacyHash !== undefined) {
    const target = sets.find((s) => s.hash === legacyHash)
    const run = save.runs[LEGACY_SET]
    const best = save.bestRunBySet[LEGACY_SET]
    next = {
      ...next,
      runs: omit(next.runs, LEGACY_SET),
      bestRunBySet: omit(next.bestRunBySet, LEGACY_SET),
      setHashes: omit(next.setHashes, LEGACY_SET),
      completedSets: next.completedSets.filter((id) => id !== LEGACY_SET),
    }
    if (target) {
      next = {
        ...next,
        runs: run ? { ...next.runs, [target.id]: run } : next.runs,
        bestRunBySet:
          best !== undefined ? { ...next.bestRunBySet, [target.id]: best } : next.bestRunBySet,
        setHashes: { ...next.setHashes, [target.id]: target.hash },
        completedSets: save.completedSets.includes(LEGACY_SET)
          ? [...new Set([...next.completedSets, target.id])]
          : next.completedSets,
      }
    }
  }
  for (const set of sets) {
    if (next.setHashes[set.id] === set.hash) continue
    next = {
      ...next,
      runs: omit(next.runs, set.id),
      bestRunBySet: omit(next.bestRunBySet, set.id),
      setHashes: { ...next.setHashes, [set.id]: set.hash },
    }
  }
  return next
}

export function withRun(save: SaveV2, setId: string, run: SavedRun | null): SaveV2 {
  return { ...save, runs: run ? { ...save.runs, [setId]: run } : omit(save.runs, setId) }
}

export function withSettings(save: SaveV2, settings: Settings): SaveV2 {
  return { ...save, settings: { ...settings } }
}

export function markCompleted(save: SaveV2, setId: string): SaveV2 {
  if (save.completedSets.includes(setId)) return save
  return { ...save, completedSets: [...save.completedSets, setId] }
}

/** Набор с индексом index открыт: первый всегда, остальные — когда пройден предыдущий. */
export function isSetUnlocked(save: SaveV2, setIds: readonly string[], index: number): boolean {
  if (index === 0) return true
  const prev = setIds[index - 1]
  return prev !== undefined && save.completedSets.includes(prev)
}

export interface BestUpdate {
  save: SaveV2
  isNewBest: boolean
}

export function recordHoleBest(save: SaveV2, levelId: string, score: number): BestUpdate {
  const prev = save.bestByLevel[levelId]
  if (prev !== undefined && prev <= score) return { save, isNewBest: false }
  return {
    save: { ...save, bestByLevel: { ...save.bestByLevel, [levelId]: score } },
    isNewBest: true,
  }
}

export function recordRunBest(save: SaveV2, setId: string, total: number): BestUpdate {
  const prev = save.bestRunBySet[setId]
  if (prev !== undefined && prev <= total) return { save, isNewBest: false }
  return {
    save: { ...save, bestRunBySet: { ...save.bestRunBySet, [setId]: total } },
    isNewBest: true,
  }
}

/** Минимум от Storage, который нужен сохранению. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export interface SaveStorage {
  read(): SaveV2
  write(save: SaveV2): void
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
  let memory: SaveV2 | null = null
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
