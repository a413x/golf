/**
 * Заглушка состояния игры для разработки UI (sandbox/ui.html). Реализует тот же GameState,
 * что и stores/game.ts трека B, но без правил: переходы упрощены, удары считаются как попало.
 * В игру не подключается.
 */
import { create } from 'zustand'
import type { GameData, GameState, Phase } from '../../core/types'
import type { CourseHole, MenuSet, UiRecords } from '../types'

export const fakeCourse: CourseHole[] = [
  { id: '01-intro', name: 'Первая лунка', par: 2 },
  { id: '02-bend', name: 'Поворот', par: 3 },
  { id: '03-windmill', name: 'Мельница', par: 3 },
  { id: '04-boost', name: 'Разгон', par: 4 },
  { id: '05-teleport', name: 'Портал', par: 4 },
]

export const fakeSets: MenuSet[] = [
  {
    id: 'easy',
    name: 'Лёгкий',
    description: 'Пять лунок, чтобы освоиться.',
    holes: 5,
    par: 16,
    unlocked: true,
    completed: false,
    bestRun: 16,
    savedLevelIndex: 2,
  },
  {
    id: 'hard',
    name: 'Сложный',
    description: 'Для тех, кто прошёл первый.',
    holes: 5,
    par: 18,
    unlocked: false,
    completed: false,
    bestRun: null,
    savedLevelIndex: null,
  },
]

/** Наборы с изменённым одним набором. */
const withSet = (sets: readonly MenuSet[], i: number, patch: Partial<MenuSet>) =>
  sets.map((s, j) => (j === i ? { ...s, ...patch } : s))

export interface DevControls {
  records: UiRecords
  /** Перейти в фазу напрямую, подставив правдоподобные данные. */
  devSetPhase(phase: Phase): void
  devSet(patch: Partial<GameData>): void
  devSetRecords(patch: Partial<UiRecords>): void
}

export type FakeGameState = GameState & DevControls

const initial: GameData = {
  phase: 'menu',
  paused: false,
  setIndex: 0,
  levelIndex: 0,
  strokes: 0,
  holeScores: [],
  lastRestPosition: [0, 0, 0],
}

const LOAD_MS = 600

export const useFakeGame = create<FakeGameState>()((set, get) => {
  const load = (levelIndex: number, holeScores: number[]) => {
    set({ phase: 'loading', paused: false, levelIndex, strokes: 0, holeScores })
    setTimeout(() => {
      if (get().phase === 'loading') get().levelLoaded([0, 0, 0])
    }, LOAD_MS)
  }
  const inPhase = (...phases: Phase[]) => phases.includes(get().phase)

  return {
    ...initial,
    records: { sets: fakeSets, bestRun: 16, newRecord: false, unlockedSetIndex: null },

    startRun: (setIndex) => {
      if (!get().records.sets[setIndex]?.unlocked) return
      set((s) => ({
        setIndex,
        records: {
          ...s.records,
          sets: withSet(s.records.sets, setIndex, { savedLevelIndex: null }),
          bestRun: s.records.sets[setIndex]?.bestRun ?? null,
          newRecord: false,
          unlockedSetIndex: null,
        },
      }))
      load(0, [])
    },
    continueRun: (setIndex) => {
      const levelIndex = get().records.sets[setIndex]?.savedLevelIndex ?? 0
      set({ setIndex })
      load(levelIndex, [2, 3, 2, 5].slice(0, levelIndex))
    },
    levelLoaded: (start) => {
      if (inPhase('loading')) set({ phase: 'aiming', lastRestPosition: start })
    },
    beginAim: () => {
      if (inPhase('aiming')) set({ phase: 'dragging' })
    },
    cancelAim: () => {
      if (inPhase('dragging')) set({ phase: 'aiming' })
    },
    shoot: () => {
      if (inPhase('dragging')) set((s) => ({ phase: 'rolling', strokes: s.strokes + 1 }))
    },
    ballStopped: () => {
      if (inPhase('rolling')) set({ phase: 'aiming' })
    },
    outOfBounds: () => {
      if (inPhase('rolling')) set((s) => ({ phase: 'outOfBounds', strokes: s.strokes + 1 }))
    },
    respawned: () => {
      if (inPhase('outOfBounds')) set({ phase: 'aiming' })
    },
    holed: () => {
      if (inPhase('rolling')) set({ phase: 'holed' })
    },
    holeAnimationDone: () => {
      if (inPhase('holed')) set({ phase: 'holeResult' })
    },
    nextHole: () => {
      if (!inPhase('holeResult')) return
      const { levelIndex, strokes, holeScores, records } = get()
      const scores = [...holeScores, strokes]
      if (levelIndex + 1 < fakeCourse.length) {
        load(levelIndex + 1, scores)
        return
      }
      const total = scores.reduce((a, b) => a + b, 0)
      const { setIndex } = get()
      const current = records.sets[setIndex]
      const newRecord = !current || current.bestRun === null || total < current.bestRun
      const next = records.sets[setIndex + 1]
      const unlockedSetIndex = next && !next.unlocked ? setIndex + 1 : null
      let sets = withSet(records.sets, setIndex, {
        completed: true,
        savedLevelIndex: null,
        bestRun: newRecord ? total : (current?.bestRun ?? null),
      })
      if (unlockedSetIndex !== null) sets = withSet(sets, unlockedSetIndex, { unlocked: true })
      set({
        phase: 'final',
        holeScores: scores,
        records: { sets, newRecord, bestRun: sets[setIndex]?.bestRun ?? null, unlockedSetIndex },
      })
    },
    restartHole: () => {
      if (!inPhase('menu', 'final')) load(get().levelIndex, get().holeScores)
    },
    toMenu: () => {
      const { phase, levelIndex, setIndex } = get()
      set((s) => ({
        ...initial,
        records: {
          ...s.records,
          newRecord: false,
          unlockedSetIndex: null,
          sets: withSet(s.records.sets, setIndex, {
            savedLevelIndex: phase === 'final' ? null : levelIndex,
          }),
        },
      }))
    },
    setPaused: (paused) => {
      if (paused && inPhase('dragging', 'menu', 'final')) return
      set({ paused })
    },

    devSetPhase: (phase) => {
      const s = get()
      const levelIndex = phase === 'final' ? fakeCourse.length - 1 : s.levelIndex
      const strokes =
        phase === 'holeResult' || phase === 'holed' ? Math.max(s.strokes, 2) : s.strokes
      const sample = [2, 3, 2, 5, 4]
      const holeScores =
        phase === 'final'
          ? sample
          : s.holeScores.length >= levelIndex
            ? s.holeScores.slice(0, levelIndex)
            : sample.slice(0, levelIndex)
      set({ phase, paused: false, levelIndex, strokes, holeScores })
    },
    devSet: (patch) => set(patch),
    devSetRecords: (patch) => set((s) => ({ records: { ...s.records, ...patch } })),
  }
})
