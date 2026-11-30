import { describe, expect, it, vi } from 'vitest'
import type { Level } from '../core/level-schema'
import type { Vec3 } from '../core/math'
import { SAVE_KEY, createSaveStorage, levelsHash, type StorageLike } from '../core/save'
import { createEmitter, type GameEvents } from '../events'
import type { LevelSet } from '../core/levels'
import { createGameStores } from './game'

function level(id: string, par: number, strokeLimit?: number): Level {
  return {
    version: 1,
    id,
    name: id,
    par,
    strokeLimit,
    start: { cell: [0, 0], height: 0 },
    tiles: [{ type: 'start', cell: [0, 0], rot: 0 }],
    elements: [],
  }
}

const LEVELS = [level('a', 2), level('b', 3, 4), level('c', 4)]
const START: Vec3 = [0, 0, 0]
const REST: Vec3 = [1, 0, 2]

function memoryStorage(
  initial: Record<string, string> = {},
): StorageLike & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v
    },
  }
}

function sets(levels: Level[] = LEVELS): LevelSet[] {
  return [
    { version: 1, id: 's1', name: 'Первый', levels },
    { version: 1, id: 's2', name: 'Второй', levels: [level('x', 2)] },
  ]
}

function setup(opts: { levels?: Level[]; ls?: ReturnType<typeof memoryStorage> } = {}) {
  const ls = opts.ls ?? memoryStorage()
  const emitter = createEmitter<GameEvents>()
  const holed = vi.fn()
  emitter.on('holed', holed)
  const stores = createGameStores({
    levelSets: sets(opts.levels),
    storage: createSaveStorage(() => ls),
    emitter,
  })
  const g = () => stores.game.getState()
  const r = () => stores.records.getState()
  /** Запись первого набора в рекордах. */
  const s1 = () => r().sets[0]!
  const saved = () => JSON.parse(ls.data[SAVE_KEY] ?? 'null')
  /** Удар, после которого мяч остановился в REST. */
  const shot = () => {
    g().beginAim()
    g().shoot([1, 0, 0])
  }
  const sink = () => {
    shot()
    g().holed()
    g().holeAnimationDone()
  }
  return { ...stores, ls, g, r, s1, saved, holed, shot, sink }
}

describe('game store: переходы', () => {
  it('полная лунка: меню → загрузка → удары → лунка → итог лунки', () => {
    const { g, shot, holed } = setup()
    expect(g().phase).toBe('menu')
    g().startRun(0)
    expect(g().phase).toBe('loading')
    g().levelLoaded(START)
    expect(g()).toMatchObject({ phase: 'aiming', strokes: 0, lastRestPosition: START })
    shot()
    expect(g()).toMatchObject({ phase: 'rolling', strokes: 1 })
    g().ballStopped(REST)
    expect(g()).toMatchObject({ phase: 'aiming', lastRestPosition: REST })
    shot()
    g().holed()
    expect(g()).toMatchObject({ phase: 'holed', strokes: 2, holeScores: [2] })
    expect(holed).toHaveBeenCalledExactlyOnceWith({ strokes: 2, par: 2 })
    g().holeAnimationDone()
    expect(g().phase).toBe('holeResult')
  })

  it('отмена прицела не засчитывает удар', () => {
    const { g } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    g().beginAim()
    g().cancelAim()
    expect(g()).toMatchObject({ phase: 'aiming', strokes: 0 })
  })

  it('запрещённые экшены игнорируются', () => {
    const { g, shot } = setup()
    g().shoot([1, 0, 0])
    g().levelLoaded(START)
    g().holed()
    expect(g()).toMatchObject({ phase: 'menu', strokes: 0 })
    g().startRun(0)
    g().levelLoaded(START)
    shot()
    g().beginAim()
    g().shoot([1, 0, 0])
    g().startRun(0)
    expect(g()).toMatchObject({ phase: 'rolling', strokes: 1 })
  })

  it('переход на следующую лунку и в итог партии', () => {
    const { g, r, sink } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    sink()
    g().nextHole()
    expect(g()).toMatchObject({ phase: 'loading', levelIndex: 1, strokes: 0 })
    g().levelLoaded(START)
    sink()
    g().nextHole()
    g().levelLoaded(START)
    sink()
    expect(r().lastHole).toMatchObject({ levelId: 'c', strokes: 1, par: 4, term: 'holeInOne' })
    g().nextHole()
    expect(g()).toMatchObject({ phase: 'final', holeScores: [1, 1, 1] })
    expect(r().lastRun).toEqual({ total: 3, par: 9, isNewBest: true, unlockedSetIndex: 1 })
    g().startRun(0)
    expect(g()).toMatchObject({ phase: 'loading', levelIndex: 0, holeScores: [] })
  })

  it('«заново» сбрасывает удары и перезагружает ту же лунку', () => {
    const { g, shot } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    shot()
    g().ballStopped(REST)
    g().restartHole()
    expect(g()).toMatchObject({ phase: 'loading', strokes: 0, levelIndex: 0 })
  })
})

describe('game store: лимит ударов и аут', () => {
  it('исчерпанный лимит завершает лунку, когда мяч остановился', () => {
    const { g, r, shot, holed } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    for (let i = 0; i < 6; i++) {
      shot()
      g().ballStopped(REST)
    }
    expect(g().phase).toBe('aiming')
    shot()
    g().ballStopped(REST)
    expect(g()).toMatchObject({ phase: 'holeResult', strokes: 7, holeScores: [7] })
    expect(r().lastHole).toMatchObject({ strokes: 7, limitReached: true, term: 'overPar' })
    expect(holed).not.toHaveBeenCalled()
  })

  it('лимит из уровня', () => {
    const { g, sink, shot } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    sink()
    g().nextHole()
    g().levelLoaded(START)
    for (let i = 0; i < 4; i++) {
      shot()
      g().ballStopped(REST)
    }
    expect(g()).toMatchObject({ phase: 'holeResult', holeScores: [1, 4] })
  })

  it('аут: штраф и возврат на позицию до удара', () => {
    const { g, shot } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    shot()
    g().ballStopped(REST)
    shot()
    g().outOfBounds()
    expect(g()).toMatchObject({ phase: 'outOfBounds', strokes: 3, lastRestPosition: REST })
    g().respawned()
    expect(g()).toMatchObject({ phase: 'aiming', strokes: 3, lastRestPosition: REST })
  })

  it('штраф за аут на последнем ударе завершает лунку со счётом лимита', () => {
    const { g, shot } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    for (let i = 0; i < 6; i++) {
      shot()
      g().ballStopped(REST)
    }
    shot()
    g().outOfBounds()
    expect(g().strokes).toBe(8)
    g().respawned()
    expect(g()).toMatchObject({ phase: 'holeResult', strokes: 7, holeScores: [7] })
  })

  it('штраф, исчерпавший лимит, завершает лунку после возврата', () => {
    const { g, shot } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    for (let i = 0; i < 5; i++) {
      shot()
      g().ballStopped(REST)
    }
    shot()
    g().outOfBounds()
    g().respawned()
    expect(g()).toMatchObject({ phase: 'holeResult', holeScores: [7] })
  })
})

describe('game store: пауза', () => {
  it('флаг поверх фазы, не в прицеливании и не в меню', () => {
    const { g } = setup()
    g().setPaused(true)
    expect(g().paused).toBe(false)
    g().startRun(0)
    g().levelLoaded(START)
    g().setPaused(true)
    expect(g()).toMatchObject({ phase: 'aiming', paused: true })
    g().setPaused(false)
    g().beginAim()
    g().setPaused(true)
    expect(g()).toMatchObject({ phase: 'dragging', paused: false })
  })

  it('на паузе нельзя ударить, но можно «заново» и «в меню»', () => {
    const { g } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    g().setPaused(true)
    g().beginAim()
    expect(g().phase).toBe('aiming')
    g().restartHole()
    expect(g()).toMatchObject({ phase: 'loading', paused: false })
    g().levelLoaded(START)
    g().setPaused(true)
    g().toMenu()
    expect(g()).toMatchObject({ phase: 'menu', paused: false })
  })

  it('события сцены на паузе не теряются', () => {
    const { g, shot } = setup()
    g().startRun(0)
    g().levelLoaded(START)
    shot()
    g().setPaused(true)
    g().ballStopped(REST)
    expect(g()).toMatchObject({ phase: 'aiming', paused: true })
  })
})

describe('game store: сохранение', () => {
  it('прогресс сохраняется после каждой лунки и восстанавливается', () => {
    const ls = memoryStorage()
    const first = setup({ ls })
    first.g().startRun(0)
    first.g().levelLoaded(START)
    first.shot()
    first.g().ballStopped(REST)
    first.sink()
    expect(first.saved()).toMatchObject({
      version: 2,
      runs: { s1: { levelIndex: 1, holeScores: [2] } },
      bestByLevel: { a: 2 },
    })
    first.g().nextHole()
    first.g().levelLoaded(START)
    first.shot()
    first.g().toMenu()

    const second = setup({ ls })
    expect(second.s1().savedLevelIndex).toBe(1)
    second.g().continueRun(0)
    expect(second.g()).toMatchObject({
      phase: 'loading',
      setIndex: 0,
      levelIndex: 1,
      holeScores: [2],
      strokes: 0,
    })
  })

  it('без сохранённой партии «продолжить» игнорируется', () => {
    const { g, s1 } = setup()
    expect(s1().savedLevelIndex).toBeNull()
    g().continueRun(0)
    expect(g().phase).toBe('menu')
  })

  it('конец партии убирает её из сохранения и пишет рекорд партии набора', () => {
    const ls = memoryStorage()
    const { g, saved, sink, s1 } = setup({ ls, levels: [level('a', 2)] })
    g().startRun(0)
    g().levelLoaded(START)
    sink()
    expect(saved()).toMatchObject({ runs: {}, bestRunBySet: { s1: 1 } })
    expect(s1()).toMatchObject({ savedLevelIndex: null, bestRun: 1, completed: true })

    const again = setup({ ls, levels: [level('a', 2)] })
    again.g().startRun(0)
    again.g().levelLoaded(START)
    again.shot()
    again.g().ballStopped(REST)
    again.sink()
    expect(again.r().lastRun).toEqual({
      total: 2,
      par: 2,
      isNewBest: false,
      unlockedSetIndex: null,
    })
    expect(again.r().lastHole).toMatchObject({ isNewBest: false, term: 'par' })
    expect(again.saved().bestRunBySet.s1).toBe(1)
  })

  it('новая партия затирает незаконченную того же набора', () => {
    const ls = memoryStorage()
    const first = setup({ ls })
    first.g().startRun(0)
    first.g().levelLoaded(START)
    first.sink()
    first.g().toMenu()
    first.g().startRun(0)
    expect(first.saved().runs.s1).toEqual({ levelIndex: 0, holeScores: [] })
  })

  it('смена лунок набора сбрасывает его партию и рекорд партии, но не рекорды лунок', () => {
    const ls = memoryStorage()
    const first = setup({ ls })
    first.g().startRun(0)
    first.g().levelLoaded(START)
    first.sink()

    const other = setup({ ls, levels: [level('a', 2), level('z', 3)] })
    expect(other.s1()).toMatchObject({ savedLevelIndex: null, bestRun: null })
    expect(other.r().bestByLevel).toEqual({ a: 1 })
    expect(other.saved().setHashes.s1).toBe(levelsHash(['a', 'z']))
  })

  it('порча данных в хранилище: игра стартует с чистого листа', () => {
    const ls = memoryStorage({ [SAVE_KEY]: '{"version":7}' })
    const { g, s1, r } = setup({ ls })
    expect(s1()).toMatchObject({ savedLevelIndex: null, bestRun: null })
    expect(r().bestByLevel).toEqual({})
    g().startRun(0)
    expect(g().phase).toBe('loading')
  })

  it('партия за пределами набора не продолжается', () => {
    const ls = memoryStorage({
      [SAVE_KEY]: JSON.stringify({
        version: 2,
        runs: { s1: { levelIndex: 5, holeScores: [1, 1, 1, 1, 1] } },
        bestByLevel: {},
        bestRunBySet: {},
        completedSets: [],
        setHashes: { s1: levelsHash(LEVELS.map((l) => l.id)) },
        settings: { volume: 1, muted: false, reduceMotion: false },
      }),
    })
    const { g, s1 } = setup({ ls })
    expect(s1().savedLevelIndex).toBeNull()
    g().continueRun(0)
    expect(g().phase).toBe('menu')
  })

  it('без localStorage игра работает в памяти', () => {
    const emitter = createEmitter<GameEvents>()
    const { game, records } = createGameStores({
      levelSets: sets(),
      storage: createSaveStorage(() => {
        throw new Error('SecurityError')
      }),
      emitter,
    })
    const g = () => game.getState()
    g().startRun(0)
    g().levelLoaded(START)
    g().beginAim()
    g().shoot([1, 0, 0])
    g().holed()
    expect(records.getState().sets[0]!.savedLevelIndex).toBe(1)
    expect(records.getState().bestByLevel).toEqual({ a: 1 })
  })
})

describe('game store: наборы лунок открываются по очереди', () => {
  it('первый набор открыт, второй закрыт: начать его нельзя', () => {
    const { g, r } = setup()
    expect(r().sets.map((s) => s.unlocked)).toEqual([true, false])
    g().startRun(1)
    expect(g().phase).toBe('menu')
  })

  it('прохождение первого набора открывает второй (один раз)', () => {
    const ls = memoryStorage()
    const { g, r, sink, saved } = setup({ ls, levels: [level('a', 2)] })
    g().startRun(0)
    g().levelLoaded(START)
    sink()
    g().nextHole()
    expect(g().phase).toBe('final')
    expect(r().lastRun?.unlockedSetIndex).toBe(1)
    expect(r().sets[1]!.unlocked).toBe(true)
    expect(saved().completedSets).toEqual(['s1'])

    g().startRun(1)
    expect(g()).toMatchObject({ phase: 'loading', setIndex: 1, levelIndex: 0 })

    // Повторное прохождение первого набора уже ничего не открывает.
    const again = setup({ ls, levels: [level('a', 2)] })
    again.g().startRun(0)
    again.g().levelLoaded(START)
    again.sink()
    expect(again.r().lastRun?.unlockedSetIndex).toBeNull()
  })

  it('лимит ударов тоже засчитывает прохождение', () => {
    const { g, r, shot } = setup({ levels: [level('a', 1, 1)] })
    g().startRun(0)
    g().levelLoaded(START)
    shot()
    g().ballStopped(REST)
    expect(g().phase).toBe('holeResult')
    expect(r().sets[1]!.unlocked).toBe(true)
  })

  it('сохранение первой версии переносится: партия и рекорд — в первый набор, он пройден', () => {
    const ls = memoryStorage({
      [SAVE_KEY]: JSON.stringify({
        version: 1,
        run: { levelIndex: 1, holeScores: [3] },
        bestByLevel: { a: 2 },
        bestRun: 9,
        levelsHash: levelsHash(LEVELS.map((l) => l.id)),
        settings: { volume: 0.5, muted: false, reduceMotion: true },
      }),
    })
    const { r, saved } = setup({ ls })
    expect(r().sets[0]).toMatchObject({ savedLevelIndex: 1, bestRun: 9, completed: true })
    expect(r().sets[1]!.unlocked).toBe(true)
    expect(saved()).toMatchObject({
      version: 2,
      runs: { s1: { levelIndex: 1, holeScores: [3] } },
      bestRunBySet: { s1: 9 },
      completedSets: ['s1'],
      settings: { volume: 0.5, reduceMotion: true },
    })
  })
})
