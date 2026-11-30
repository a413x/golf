/**
 * Лунки и наборы лунок из levels/. Набор («уровень» в интерфейсе) — папка `levels/NN-имя/`
 * с описанием `course.json` и лунками `NN-*.json`. Порядок папок = порядок наборов,
 * порядок файлов в папке = порядок лунок.
 */
import { LevelSchema, LevelSetSchema, type Level, type LevelSetMeta } from './level-schema'

const holeFiles = import.meta.glob<unknown>('../../levels/*/[0-9]*.json', {
  eager: true,
  import: 'default',
})
const setFiles = import.meta.glob<unknown>('../../levels/*/course.json', {
  eager: true,
  import: 'default',
})

const byPath = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]) =>
  a.localeCompare(b)

/** Все лунки всех наборов по порядку: для проверок уровней в тестах. */
export const levelFiles: ReadonlyArray<readonly [path: string, data: unknown]> =
  Object.entries(holeFiles).sort(byPath)

/** Папка набора по пути файла: `../../levels/01-easy/02-water.json` → `01-easy`. */
const folderOf = (path: string) => path.split('/').slice(-2, -1)[0]!

export interface LevelSet extends LevelSetMeta {
  levels: Level[]
}

function parse<T>(
  schema: { safeParse(d: unknown): { success: boolean; data?: T; error?: { message: string } } },
  path: string,
  data: unknown,
): T {
  const result = schema.safeParse(data)
  if (!result.success) throw new Error(`${path} не прошёл проверку:\n${result.error!.message}`)
  return result.data!
}

/** Наборы лунок по порядку папок. Бросает ошибку, если в папке нет описания или лунок. */
export function loadLevelSets(): LevelSet[] {
  return Object.entries(setFiles)
    .sort(byPath)
    .map(([path, data]) => {
      const meta = parse<LevelSetMeta>(LevelSetSchema, path, data)
      const folder = folderOf(path)
      const levels = levelFiles
        .filter(([p]) => folderOf(p) === folder)
        .map(([p, d]) => parse<Level>(LevelSchema, p, d))
      if (levels.length === 0) throw new Error(`В наборе ${folder} нет лунок`)
      return { ...meta, levels }
    })
}
