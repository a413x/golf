import { describe, expect, it, vi } from 'vitest'
import type { Level } from '../core/level-schema'
import type { Vec3 } from '../core/math'
import { SAVE_KEY, createSaveStorage, levelsHash, type StorageLike } from '../core/save'
import { createEmitter, type GameEvents } from '../events'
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

function setup(opts: { levels?: Level[]; ls?: ReturnType<typeof memoryStorage> } = {}) {
  const ls = opts.ls ?? memoryStorage()
  const emitter = createEmitter<GameEvents>()
  const holed = vi.fn()
  emitter.on('holed', holed)
  const stores = createGameStores({
    levels: opts.levels ?? LEVELS,
    storage: createSaveStorage(() => ls),
    emitter,
  })
  const g = () => stores.game.getState()
  const r = () => stores.records.getState()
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
  return { ...stores, ls, g, r, saved, holed, shot, sink }
}

describe('game store: переходы', () => {
  it('полная лунка: меню → загрузка → удары → лунка → итог лунки', () => {
    const { g, shot, holed } = setup()
    expect(g().phase).toBe('menu')
    g().startRun()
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
    g().startRun()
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
    g().startRun()
    g().levelLoaded(START)
    shot()
    g().beginAim()
    g().shoot([1, 0, 0])
    g().startRun()
    expect(g()).toMatchObject({ phase: 'rolling', strokes: 1 })
  })

  it('переход на следующую лунку и в итог партии', () => {
    const { g, r, sink } = setup()
    g().startRun()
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
    expect(r().lastRun).toEqual({ total: 3, par: 9, isNewBest: true })
    g().startRun()
    expect(g()).toMatchObject({ phase: 'loading', levelIndex: 0, holeScores: [] })
  })

  it('«заново» сбрасывает удары и перезагружает ту же лунку', () => {
    const { g, shot } = setup()
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    g().startRun()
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
    first.g().startRun()
    first.g().levelLoaded(START)
    first.shot()
    first.g().ballStopped(REST)
    first.sink()
    expect(first.saved()).toMatchObject({
      run: { levelIndex: 1, holeScores: [2] },
      bestByLevel: { a: 2 },
    })
    first.g().nextHole()
    first.g().levelLoaded(START)
    first.shot()
    first.g().toMenu()

    const second = setup({ ls })
    expect(second.r().hasSavedRun).toBe(true)
    second.g().continueRun()
    expect(second.g()).toMatchObject({
      phase: 'loading',
      levelIndex: 1,
      holeScores: [2],
      strokes: 0,
    })
  })

  it('без сохранённой партии «продолжить» игнорируется', () => {
    const { g, r } = setup()
    expect(r().hasSavedRun).toBe(false)
    g().continueRun()
    expect(g().phase).toBe('menu')
  })

  it('конец партии убирает её из сохранения и пишет рекорд партии', () => {
    const ls = memoryStorage()
    const { g, saved, sink, r } = setup({ ls, levels: [level('a', 2)] })
    g().startRun()
    g().levelLoaded(START)
    sink()
    expect(saved()).toMatchObject({ run: null, bestRun: 1 })
    expect(r()).toMatchObject({ hasSavedRun: false, bestRun: 1 })

    const again = setup({ ls, levels: [level('a', 2)] })
    again.g().startRun()
    again.g().levelLoaded(START)
    again.shot()
    again.g().ballStopped(REST)
    again.sink()
    expect(again.r().lastRun).toEqual({ total: 2, par: 2, isNewBest: false })
    expect(again.r().lastHole).toMatchObject({ isNewBest: false, term: 'par' })
    expect(again.saved().bestRun).toBe(1)
  })

  it('новая партия затирает незаконченную', () => {
    const ls = memoryStorage()
    const first = setup({ ls })
    first.g().startRun()
    first.g().levelLoaded(START)
    first.sink()
    first.g().toMenu()
    first.g().startRun()
    expect(first.saved().run).toEqual({ levelIndex: 0, holeScores: [] })
  })

  it('смена набора уровней сбрасывает партию и рекорд партии', () => {
    const ls = memoryStorage()
    const first = setup({ ls })
    first.g().startRun()
    first.g().levelLoaded(START)
    first.sink()

    const other = setup({ ls, levels: [level('a', 2), level('z', 3)] })
    expect(other.r()).toMatchObject({ hasSavedRun: false, bestRun: null, bestByLevel: { a: 1 } })
    expect(other.saved().levelsHash).toBe(levelsHash(['a', 'z']))
  })

  it('порча данных в хранилище: игра стартует с чистого листа', () => {
    const ls = memoryStorage({ [SAVE_KEY]: '{"version":7}' })
    const { g, r } = setup({ ls })
    expect(r()).toMatchObject({ hasSavedRun: false, bestRun: null, bestByLevel: {} })
    g().startRun()
    expect(g().phase).toBe('loading')
  })

  it('партия за пределами набора уровней не продолжается', () => {
    const ls = memoryStorage({
      [SAVE_KEY]: JSON.stringify({
        version: 1,
        run: { levelIndex: 5, holeScores: [1, 1, 1, 1, 1] },
        bestByLevel: {},
        bestRun: null,
        levelsHash: levelsHash(LEVELS.map((l) => l.id)),
        settings: { volume: 1, muted: false, reduceMotion: false },
      }),
    })
    const { g, r } = setup({ ls })
    expect(r().hasSavedRun).toBe(false)
    g().continueRun()
    expect(g().phase).toBe('menu')
  })

  it('без localStorage игра работает в памяти', () => {
    const emitter = createEmitter<GameEvents>()
    const { game, records } = createGameStores({
      levels: LEVELS,
      storage: createSaveStorage(() => {
        throw new Error('SecurityError')
      }),
      emitter,
    })
    const g = () => game.getState()
    g().startRun()
    g().levelLoaded(START)
    g().beginAim()
    g().shoot([1, 0, 0])
    g().holed()
    expect(records.getState()).toMatchObject({ hasSavedRun: true, bestByLevel: { a: 1 } })
  })
})
