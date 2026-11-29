import { describe, expect, it } from 'vitest'
import { LevelSchema } from './level-schema'
import { levelFiles } from './levels'

describe('levels', () => {
  it('есть хотя бы один уровень', () => {
    expect(levelFiles.length).toBeGreaterThan(0)
  })

  it.each(levelFiles)('%s проходит схему', (path, data) => {
    const result = LevelSchema.safeParse(data)
    expect(result.success, result.error?.message).toBe(true)
    expect(path).toContain(`${result.data?.id}.json`)
  })

  it('id уровней уникальны', () => {
    const ids = levelFiles.map(([, data]) => LevelSchema.parse(data).id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
