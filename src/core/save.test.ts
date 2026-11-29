import { describe, expect, it } from 'vitest'
import {
  SAVE_KEY,
  createSaveStorage,
  defaultSave,
  levelsHash,
  parseSave,
  readSettings,
  reconcileLevels,
  recordHoleBest,
  recordRunBest,
  withRun,
  writeSettings,
  type SaveV1,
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

const sample: SaveV1 = {
  ...defaultSave(),
  run: { levelIndex: 1, holeScores: [3] },
  bestByLevel: { '01-intro': 2 },
  bestRun: 9,
  levelsHash: 'abc',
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
    ['неизвестная версия', JSON.stringify({ ...sample, version: 2 })],
    ['без версии', JSON.stringify({ ...sample, version: undefined })],
    ['неверный тип поля', JSON.stringify({ ...sample, bestRun: 'много' })],
    [
      'громкость вне диапазона',
      JSON.stringify({ ...sample, settings: { ...sample.settings, volume: 5 } }),
    ],
    [
      'отрицательный индекс',
      JSON.stringify({ ...sample, run: { levelIndex: -1, holeScores: [] } }),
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

  it('лучший результат партии', () => {
    const first = recordRunBest(defaultSave(), 10)
    expect(first).toMatchObject({ isNewBest: true, save: { bestRun: 10 } })
    expect(recordRunBest(first.save, 11)).toMatchObject({ isNewBest: false, save: { bestRun: 10 } })
    expect(recordRunBest(first.save, 9).save.bestRun).toBe(9)
  })
})

describe('набор уровней', () => {
  it('хеш зависит от состава и порядка', () => {
    expect(levelsHash(['a', 'b'])).toBe(levelsHash(['a', 'b']))
    expect(levelsHash(['a', 'b'])).not.toBe(levelsHash(['b', 'a']))
    expect(levelsHash(['a', 'b'])).not.toBe(levelsHash(['a', 'b', 'c']))
    expect(levelsHash(['ab'])).not.toBe(levelsHash(['a', 'b']))
  })

  it('смена набора сбрасывает партию и лучший результат, но не рекорды лунок', () => {
    const next = reconcileLevels(sample, 'другой')
    expect(next).toMatchObject({
      run: null,
      bestRun: null,
      levelsHash: 'другой',
      bestByLevel: sample.bestByLevel,
    })
  })

  it('тот же набор ничего не меняет', () => {
    expect(reconcileLevels(sample, 'abc')).toBe(sample)
  })
})

describe('настройки', () => {
  it('читаются и пишутся, не трогая партию', () => {
    const save = createSaveStorage(() => memoryStorage())
    save.write(withRun(defaultSave(), { levelIndex: 2, holeScores: [2, 3] }))
    writeSettings(save, { volume: 0.3, muted: true, reduceMotion: true })
    expect(readSettings(save)).toEqual({ volume: 0.3, muted: true, reduceMotion: true })
    expect(save.read().run).toEqual({ levelIndex: 2, holeScores: [2, 3] })
  })
})
