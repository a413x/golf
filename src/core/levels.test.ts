import { describe, expect, it } from 'vitest'
import { TILE_CATALOG } from '../scene/tiles/catalog'
import { buildCourse } from './course'
import { LevelSchema } from './level-schema'
import { levelFiles, loadLevelSets } from './levels'
import { validateWater } from './water'

describe('levels', () => {
  it('есть хотя бы один уровень', () => {
    expect(levelFiles.length).toBeGreaterThan(0)
  })

  it.each(levelFiles)('%s проходит схему и собирается из каталога тайлов', (path, data) => {
    const result = LevelSchema.safeParse(data)
    expect(result.success, result.error?.message).toBe(true)
    expect(path).toContain(`${result.data?.id}.json`)
    expect(() => buildCourse(result.data!, TILE_CATALOG, 0.05)).not.toThrow()
  })

  it.each(levelFiles)(
    '%s: вода не перекрывает старт, лунку и пол, не уходит от трассы',
    (_, data) => {
      expect(validateWater(LevelSchema.parse(data), TILE_CATALOG)).toEqual([])
    },
  )

  it('id уровней уникальны', () => {
    const ids = levelFiles.map(([, data]) => LevelSchema.parse(data).id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('наборы лунок (уровни)', () => {
  const sets = loadLevelSets()

  it('у каждой папки уровня есть описание и пять лунок', () => {
    expect(sets.length).toBeGreaterThanOrEqual(2)
    for (const set of sets) expect(set.levels, set.id).toHaveLength(5)
  })

  it('id уровней уникальны, а лунки разных уровней не повторяются', () => {
    expect(new Set(sets.map((s) => s.id)).size).toBe(sets.length)
    const all = sets.flatMap((s) => s.levels.map((l) => l.id))
    expect(new Set(all).size).toBe(all.length)
    expect(all.length).toBe(levelFiles.length)
  })

  it('у каждого уровня есть превью (npm run previews)', () => {
    const previews = Object.keys(
      import.meta.glob('../../public/previews/*.webp', {
        query: '?url',
        import: 'default',
        eager: true,
      }),
    ).map((p) => p.split('/').pop())
    for (const set of sets) expect(previews, set.id).toContain(`${set.id}.webp`)
  })
})
