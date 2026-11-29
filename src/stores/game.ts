/**
 * Партия: фаза, уровень, удары. docs/architecture.md §4, §5, §11.
 *
 * Store реализует контракт GameState поверх core/phases.ts (что разрешено), core/scoring.ts
 * (как считать) и core/save.ts (что сохранять). Запрещённые в текущей фазе экшены игнорируются.
 * Рядом лежит store рекордов: снимок сохранения и результаты последней лунки и партии для UI.
 */
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Level } from '../core/level-schema'
import { loadLevels } from '../core/levels'
import type { Vec3 } from '../core/math'
import {
  canPause,
  isBlockedByPause,
  transition,
  type PhaseEvent,
  type TransitionContext,
} from '../core/phases'
import {
  levelsHash,
  reconcileLevels,
  recordHoleBest,
  recordRunBest,
  saveStorage,
  withRun,
  type SavedRun,
  type SaveStorage,
  type SaveV1,
} from '../core/save'
import {
  holeScore,
  isLimitReached,
  runPar,
  runTotal,
  scoreTerm,
  strokeLimit,
  withPenalty,
  type ScoreTerm,
} from '../core/scoring'
import type { GameData, GameState } from '../core/types'
import { events, type Emitter, type GameEvents } from '../events'

export interface HoleResult {
  levelId: string
  strokes: number
  par: number
  term: ScoreTerm
  /** Счёт упёрся в лимит ударов, мяч не попал в лунку. */
  limitReached: boolean
  isNewBest: boolean
}

export interface RunResult {
  total: number
  par: number
  isNewBest: boolean
}

export interface RecordsState {
  /** Есть незаконченная партия: в меню показываем «Продолжить». */
  hasSavedRun: boolean
  bestByLevel: Readonly<Record<string, number>>
  bestRun: number | null
  /** Результат последней завершённой лунки, для экрана holeResult. */
  lastHole: HoleResult | null
  /** Итог последней завершённой партии, для экрана final. */
  lastRun: RunResult | null
}

export interface GameDeps {
  levels: readonly Level[]
  storage: SaveStorage
  emitter: Emitter<GameEvents>
}

export interface GameStores {
  levels: readonly Level[]
  game: StoreApi<GameState>
  records: StoreApi<RecordsState>
}

const ORIGIN: Vec3 = [0, 0, 0]

/** Сохранённая партия, которую можно продолжить на текущем наборе уровней. */
function resumableRun(save: SaveV1, levelCount: number): SavedRun | null {
  const run = save.run
  if (!run) return null
  if (run.levelIndex >= levelCount || run.holeScores.length !== run.levelIndex) return null
  return run
}

export function createGameStores({ levels, storage, emitter }: GameDeps): GameStores {
  const hash = levelsHash(levels.map((l) => l.id))
  let save = storage.read()
  const reconciled = reconcileLevels(save, hash)
  if (reconciled !== save) {
    save = reconciled
    storage.write(save)
  }

  const recordsFrom = (
    s: SaveV1,
  ): Pick<RecordsState, 'hasSavedRun' | 'bestByLevel' | 'bestRun'> => ({
    hasSavedRun: resumableRun(s, levels.length) !== null,
    bestByLevel: s.bestByLevel,
    bestRun: s.bestRun,
  })

  const records = createStore<RecordsState>()(() => ({
    ...recordsFrom(save),
    lastHole: null,
    lastRun: null,
  }))

  const persist = (next: SaveV1, extra: Partial<RecordsState> = {}) => {
    // Настройки пишет stores/settings.ts в ту же запись: берём их свежими, чтобы не затереть.
    save = { ...next, settings: storage.read().settings }
    storage.write(save)
    records.setState({ ...recordsFrom(save), ...extra })
  }

  const game = createStore<GameState>()((set, get) => {
    const level = (): Level | undefined => levels[get().levelIndex]
    const limit = (): number => {
      const l = level()
      return l ? strokeLimit(l) : Infinity
    }

    /** Новая фаза или null, если событие сейчас запрещено. */
    const step = (event: PhaseEvent, ctx?: TransitionContext) => {
      const s = get()
      if (s.paused && isBlockedByPause(event)) return null
      return transition(s.phase, event, ctx)
    }

    /** Лунка завершена: записать счёт и рекорды, сохранить прогресс (F-60). */
    const completeHole = (strokes: number, limitReached: boolean): Partial<GameData> => {
      const s = get()
      const l = level()
      if (!l) return {}
      const score = holeScore(strokes, strokeLimit(l))
      const holeScores = [...s.holeScores, score]
      const hole = recordHoleBest(save, l.id, score)
      let next = hole.save
      let lastRun: RunResult | null = null
      if (s.levelIndex === levels.length - 1) {
        const total = runTotal(holeScores)
        const run = recordRunBest(next, total)
        next = withRun(run.save, null)
        lastRun = { total, par: runPar(levels), isNewBest: run.isNewBest }
      } else {
        next = withRun(next, { levelIndex: s.levelIndex + 1, holeScores })
      }
      persist(next, {
        lastHole: {
          levelId: l.id,
          strokes: score,
          par: l.par,
          term: scoreTerm(score, l.par),
          limitReached,
          isNewBest: hole.isNewBest,
        },
        lastRun,
      })
      return { holeScores, strokes: score }
    }

    return {
      phase: 'menu',
      paused: false,
      levelIndex: 0,
      strokes: 0,
      holeScores: [],
      lastRestPosition: ORIGIN,

      startRun() {
        const phase = levels.length > 0 ? step('startRun') : null
        if (!phase) return
        persist(withRun(save, { levelIndex: 0, holeScores: [] }), { lastHole: null, lastRun: null })
        set({
          phase,
          paused: false,
          levelIndex: 0,
          strokes: 0,
          holeScores: [],
          lastRestPosition: ORIGIN,
        })
      },

      continueRun() {
        const run = resumableRun(save, levels.length)
        const phase = run ? step('continueRun') : null
        if (!run || !phase) return
        records.setState({ lastHole: null, lastRun: null })
        set({
          phase,
          paused: false,
          levelIndex: run.levelIndex,
          strokes: 0,
          holeScores: [...run.holeScores],
          lastRestPosition: ORIGIN,
        })
      },

      levelLoaded(start) {
        const phase = step('levelLoaded')
        if (phase) set({ phase, strokes: 0, lastRestPosition: start })
      },

      beginAim() {
        const phase = step('beginAim')
        if (phase) set({ phase })
      },

      cancelAim() {
        const phase = step('cancelAim')
        if (phase) set({ phase })
      },

      // Импульс применяет сцена; правилам важен только факт удара.
      shoot(_impulse) {
        const phase = step('shoot')
        if (phase) set({ phase, strokes: get().strokes + 1 })
      },

      ballStopped(position) {
        const limitReached = isLimitReached(get().strokes, limit())
        const phase = step('ballStopped', { limitReached })
        if (!phase) return
        if (phase === 'holeResult') set({ phase, ...completeHole(get().strokes, true) })
        else set({ phase, lastRestPosition: position })
      },

      outOfBounds() {
        const phase = step('outOfBounds')
        if (phase) set({ phase, strokes: withPenalty(get().strokes) })
      },

      respawned() {
        const limitReached = isLimitReached(get().strokes, limit())
        const phase = step('respawned', { limitReached })
        if (!phase) return
        if (phase === 'holeResult') set({ phase, ...completeHole(get().strokes, true) })
        else set({ phase })
      },

      holed() {
        const phase = step('holed')
        const l = level()
        if (!phase || !l) return
        const patch = completeHole(get().strokes, false)
        set({ phase, ...patch })
        emitter.emit('holed', { strokes: get().strokes, par: l.par })
      },

      holeAnimationDone() {
        const phase = step('holeAnimationDone')
        if (phase) set({ phase })
      },

      nextHole() {
        const s = get()
        const phase = step('nextHole', { isLastHole: s.levelIndex >= levels.length - 1 })
        if (!phase) return
        if (phase === 'loading') set({ phase, levelIndex: s.levelIndex + 1, strokes: 0 })
        else set({ phase })
      },

      restartHole() {
        const phase = step('restartHole')
        if (phase) set({ phase, paused: false, strokes: 0 })
      },

      toMenu() {
        const phase = step('toMenu')
        if (phase) set({ phase, paused: false, strokes: 0 })
      },

      setPaused(paused) {
        if (paused === get().paused) return
        if (paused && !canPause(get().phase)) return
        set({ paused })
      },
    }
  })

  return { levels, game, records }
}

const stores = createGameStores({ levels: loadLevels(), storage: saveStorage, emitter: events })

/** Упорядоченный список уровней партии. */
export const levels = stores.levels
export const gameStore = stores.game
export const recordsStore = stores.records

export function useGame<T>(selector: (state: GameState) => T): T {
  return useStore(gameStore, selector)
}

export function useRecords<T>(selector: (state: RecordsState) => T): T {
  return useStore(recordsStore, selector)
}

/** Текущий уровень партии. */
export function currentLevel(state: Pick<GameData, 'levelIndex'>): Level | undefined {
  return levels[state.levelIndex]
}

/** Лимит ударов текущего уровня, для HUD. */
export function currentStrokeLimit(state: Pick<GameData, 'levelIndex'>): number | undefined {
  const l = currentLevel(state)
  return l ? strokeLimit(l) : undefined
}
