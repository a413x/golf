import { describe, expect, it } from 'vitest'
import {
  SAVE_KEY,
  createSaveStorage,
  defaultSave,
  levelsHash,
  parseSave,
  readSettings,
  isSetUnlocked,
  LEGACY_SET,
  markCompleted,
  migrateV1,
  reconcileSets,
  recordHoleBest,
  recordRunBest,
  withRun,
  writeSettings,
  type SaveV1,
  type SaveV2,
  type StorageLike,
} from './save'

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Record<string, string>
} {
  const data = { ...initial }
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v
    },
  }
}

const throwing: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
}

const sample: SaveV2 = {
  ...defaultSave(),
  runs: { easy: { levelIndex: 1, holeScores: [3] } },
  bestByLevel: { '01-intro': 2 },
  bestRunBySet: { easy: 9 },
  completedSets: ['easy'],
  setHashes: { easy: 'abc' },
}

const sampleV1: SaveV1 = {
  version: 1,
  run: { levelIndex: 1, holeScores: [3] },
  bestByLevel: { '01-intro': 2 },
  bestRun: 9,
  levelsHash: 'abc',
  settings: { volume: 0.5, muted: true, reduceMotion: false },
}

describe('parseSave', () => {
  it('пустое хранилище → значения по умолчанию', () => {
    expect(parseSave(null)).toEqual(defaultSave())
  })

  it('читает валидное сохранение', () => {
    expect(parseSave(JSON.stringify(sample))).toEqual(sample)
  })

  it.each([
    ['битый JSON', '{"version":1,'],
    ['не объект', '42'],
    ['неизвестная версия', JSON.stringify({ ...sample, version: 3 })],
    ['без версии', JSON.stringify({ ...sample, version: undefined })],
    ['неверный тип поля', JSON.stringify({ ...sample, bestRunBySet: { easy: 'много' } })],
    [
      'громкость вне диапазона',
      JSON.stringify({ ...sample, settings: { ...sample.settings, volume: 5 } }),
    ],
    [
      'отрицательный индекс',
      JSON.stringify({ ...sample, runs: { easy: { levelIndex: -1, holeScores: [] } } }),
    ],
  ])('%s → значения по умолчанию', (_, raw) => {
    expect(parseSave(raw)).toEqual(defaultSave())
  })
})

describe('createSaveStorage', () => {
  it('пишет под ключом minigolf:save и читает после перезагрузки', () => {
    const ls = memoryStorage()
    createSaveStorage(() => ls).write(sample)
    expect(JSON.parse(ls.data[SAVE_KEY]!)).toEqual(sample)
    expect(createSaveStorage(() => ls).read()).toEqual(sample)
  })

  it('порча данных в хранилище → значения по умолчанию', () => {
    const ls = memoryStorage({ [SAVE_KEY]: 'мусор' })
    expect(createSaveStorage(() => ls).read()).toEqual(defaultSave())
  })

  it('хранилище бросает → работаем в памяти', () => {
    const save = createSaveStorage(() => throwing)
    expect(save.read()).toEqual(defaultSave())
    save.write(sample)
    expect(save.read()).toEqual(sample)
  })

  it('сам доступ к localStorage бросает → работаем в памяти', () => {
    const save = createSaveStorage(() => {
      throw new Error('SecurityError')
    })
    save.write(sample)
    expect(save.read()).toEqual(sample)
  })

  it('хранилища нет → работаем в памяти', () => {
    const save = createSaveStorage(() => null)
    save.write(sample)
    expect(save.read()).toEqual(sample)
  })

  it('отдаёт копию: изменение результата не портит сохранение', () => {
    const save = createSaveStorage(() => memoryStorage())
    save.write(sample)
    save.read().bestByLevel['x'] = 1
    expect(save.read().bestByLevel).toEqual({ '01-intro': 2 })
  })
})

describe('рекорды', () => {
  it('лучший счёт лунки обновляется только при улучшении', () => {
    const first = recordHoleBest(defaultSave(), 'a', 4)
    expect(first).toMatchObject({ isNewBest: true, save: { bestByLevel: { a: 4 } } })
    expect(recordHoleBest(first.save, 'a', 4).isNewBest).toBe(false)
    expect(recordHoleBest(first.save, 'a', 5).save.bestByLevel['a']).toBe(4)
    expect(recordHoleBest(first.save, 'a', 3)).toMatchObject({
      isNewBest: true,
      save: { bestByLevel: { a: 3 } },
    })
  })

  it('лучший результат партии — у каждого набора свой', () => {
    const first = recordRunBest(defaultSave(), 'easy', 10)
    expect(first).toMatchObject({ isNewBest: true, save: { bestRunBySet: { easy: 10 } } })
    expect(recordRunBest(first.save, 'easy', 11)).toMatchObject({
      isNewBest: false,
      save: { bestRunBySet: { easy: 10 } },
    })
    expect(recordRunBest(first.save, 'easy', 9).save.bestRunBySet['easy']).toBe(9)
    expect(recordRunBest(first.save, 'hard', 20).save.bestRunBySet).toEqual({ easy: 10, hard: 20 })
  })
})

describe('наборы лунок', () => {
  it('хеш зависит от состава и порядка', () => {
    expect(levelsHash(['a', 'b'])).toBe(levelsHash(['a', 'b']))
    expect(levelsHash(['a', 'b'])).not.toBe(levelsHash(['b', 'a']))
    expect(levelsHash(['a', 'b'])).not.toBe(levelsHash(['a', 'b', 'c']))
    expect(levelsHash(['ab'])).not.toBe(levelsHash(['a', 'b']))
  })

  it('смена лунок набора сбрасывает его партию и лучший результат, но не рекорды лунок и пройденность', () => {
    const next = reconcileSets(sample, [{ id: 'easy', hash: 'другой' }])
    expect(next.runs).toEqual({})
    expect(next.bestRunBySet).toEqual({})
    expect(next.setHashes).toEqual({ easy: 'другой' })
    expect(next.bestByLevel).toEqual(sample.bestByLevel)
    expect(next.completedSets).toEqual(['easy'])
  })

  it('те же наборы ничего не меняют', () => {
    expect(reconcileSets(sample, [{ id: 'easy', hash: 'abc' }])).toBe(sample)
  })

  it('наборы с прежними id (easy, hard) переезжают под номера, пройденность сохраняется', () => {
    const old = { ...sample, completedSets: ['easy', 'hard'] }
    const same = reconcileSets(old, [
      { id: '1', hash: 'abc' },
      { id: '2', hash: 'zzz' },
    ])
    expect(same).toMatchObject({
      runs: { '1': sample.runs['easy'] },
      bestRunBySet: { '1': 9 },
      completedSets: ['1', '2'],
      setHashes: { '1': 'abc', '2': 'zzz' },
    })
    expect(Object.keys(same.runs)).not.toContain('easy')
    expect(Object.keys(same.setHashes)).not.toContain('easy')
    // Лунки набора изменились: партия и рекорд набора сбрасываются, пройденность остаётся.
    const changed = reconcileSets(old, [{ id: '1', hash: 'другой' }])
    expect(changed.runs).toEqual({})
    expect(changed.completedSets).toEqual(['1', 'hard'])
    expect(isSetUnlocked(changed, ['1', '2'], 1)).toBe(true)
  })

  it('данные под новым id не затираются прежними', () => {
    const both = { ...sample, setHashes: { easy: 'abc', '1': 'new' } }
    expect(reconcileSets(both, [{ id: '1', hash: 'new' }]).setHashes).toEqual({
      easy: 'abc',
      '1': 'new',
    })
  })

  it('открыт первый набор и наборы после пройденных', () => {
    const ids = ['easy', 'hard', 'pro']
    const save = markCompleted(defaultSave(), 'easy')
    expect([0, 1, 2].map((i) => isSetUnlocked(save, ids, i))).toEqual([true, true, false])
    expect([0, 1, 2].map((i) => isSetUnlocked(defaultSave(), ids, i))).toEqual([true, false, false])
  })
})

describe('перенос первой версии', () => {
  it('parseSave читает первую версию и переносит её во вторую', () => {
    const v2 = parseSave(JSON.stringify(sampleV1))
    expect(v2).toEqual(migrateV1(sampleV1))
    expect(v2).toMatchObject({
      version: 2,
      runs: { [LEGACY_SET]: sampleV1.run },
      bestRunBySet: { [LEGACY_SET]: 9 },
      completedSets: [LEGACY_SET],
      setHashes: { [LEGACY_SET]: 'abc' },
      bestByLevel: sampleV1.bestByLevel,
      settings: sampleV1.settings,
    })
  })

  it('reconcileSets отдаёт данные первой версии набору с тем же хешем', () => {
    const next = reconcileSets(migrateV1(sampleV1), [
      { id: 'easy', hash: 'abc' },
      { id: 'hard', hash: 'zzz' },
    ])
    expect(next).toMatchObject({
      runs: { easy: sampleV1.run },
      bestRunBySet: { easy: 9 },
      completedSets: ['easy'],
      setHashes: { easy: 'abc', hard: 'zzz' },
    })
    expect(Object.keys(next.runs)).not.toContain(LEGACY_SET)
  })

  it('если набора с тем же хешем нет, партия и рекорд первой версии отбрасываются', () => {
    const next = reconcileSets(migrateV1(sampleV1), [{ id: 'easy', hash: 'другой' }])
    expect(next.runs).toEqual({})
    expect(next.bestRunBySet).toEqual({})
    expect(next.completedSets).toEqual([])
    expect(next.bestByLevel).toEqual(sampleV1.bestByLevel)
  })
})

describe('настройки', () => {
  it('читаются и пишутся, не трогая партию', () => {
    const save = createSaveStorage(() => memoryStorage())
    save.write(withRun(defaultSave(), 'easy', { levelIndex: 2, holeScores: [2, 3] }))
    writeSettings(save, { volume: 0.3, muted: true, reduceMotion: true })
    expect(readSettings(save)).toEqual({ volume: 0.3, muted: true, reduceMotion: true })
    expect(save.read().runs['easy']).toEqual({ levelIndex: 2, holeScores: [2, 3] })
  })
})
