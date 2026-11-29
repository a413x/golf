import { LevelSchema, type Level } from './level-schema'

/** Файлы уровней из levels/ в порядке имён: порядок файлов = порядок лунок. */
const files = import.meta.glob<unknown>('../../levels/*.json', { eager: true, import: 'default' })

export const levelFiles: ReadonlyArray<readonly [path: string, data: unknown]> = Object.entries(
  files,
).sort(([a], [b]) => a.localeCompare(b))

export function loadLevels(): Level[] {
  return levelFiles.map(([path, data]) => {
    const result = LevelSchema.safeParse(data)
    if (!result.success) {
      throw new Error(`Уровень ${path} не прошёл проверку:\n${result.error.message}`)
    }
    return result.data
  })
}
