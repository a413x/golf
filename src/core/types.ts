/**
 * КОНТРАКТ. Меняется только отдельным коммитом в main: на него опираются параллельные треки.
 * Автомат фаз и смысл переходов: docs/architecture.md §4, состояние: §5.
 */
import type { Vec3 } from './math'

export type Phase =
  | 'menu'
  | 'loading'
  | 'aiming'
  | 'dragging'
  | 'rolling'
  | 'outOfBounds'
  | 'holed'
  | 'holeResult'
  | 'final'

export interface GameData {
  phase: Phase
  /** Флаг поверх фазы, не отдельная фаза. В фазе 'dragging' не включается. */
  paused: boolean
  /**
   * Индекс набора лунок («уровня» в интерфейсе: Лёгкий, Сложный…) в упорядоченном списке наборов.
   * Партия играется внутри одного набора.
   */
  setIndex: number
  /** Индекс текущей лунки внутри набора. */
  levelIndex: number
  /** Удары на текущей лунке, включая штрафные. */
  strokes: number
  /** Счёт пройденных лунок текущей партии, по порядку. */
  holeScores: number[]
  /** Позиция мяча перед последним ударом: сюда он возвращается после аута. */
  lastRestPosition: Vec3
}

/**
 * Экшены — единственный способ менять состояние игры. Событие, запрещённое в текущей фазе,
 * игнорируется (таблица переходов в core/phases.ts).
 */
export interface GameActions {
  /**
   * menu/final → loading: новая партия набора setIndex с первой лунки. Набор должен быть открыт
   * (первый открыт всегда, следующий — после прохождения предыдущего), иначе экшен игнорируется.
   */
  startRun(setIndex: number): void
  /** menu → loading: продолжить сохранённую партию набора setIndex. */
  continueRun(setIndex: number): void
  /** loading → aiming: уровень построен, мяч на старте. */
  levelLoaded(start: Vec3): void
  /** aiming → dragging: игрок зажал ЛКМ на мяче. */
  beginAim(): void
  /** dragging → aiming: отмена удара (Esc, ПКМ, слишком слабая сила). Удар не засчитывается. */
  cancelAim(): void
  /** dragging → rolling: удар, strokes + 1. Импульс применяет сцена. */
  shoot(impulse: Vec3): void
  /** rolling → aiming (или holeResult при исчерпанном лимите ударов). */
  ballStopped(position: Vec3): void
  /** rolling → outOfBounds: вода или аут, strokes + 1. */
  outOfBounds(): void
  /** outOfBounds → aiming: мяч возвращён на lastRestPosition. */
  respawned(): void
  /** rolling → holed: мяч в лунке и почти остановился. */
  holed(): void
  /** holed → holeResult: анимация и эффекты попадания закончились. */
  holeAnimationDone(): void
  /** holeResult → loading (следующий уровень) или final (последний уровень). */
  nextHole(): void
  /** Любая игровая фаза → loading того же уровня; strokes = 0. */
  restartHole(): void
  /** Любая фаза → menu. Незаконченная партия остаётся в сохранении. */
  toMenu(): void
  setPaused(paused: boolean): void
}

export type GameState = GameData & GameActions
