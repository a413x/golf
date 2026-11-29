/**
 * Автомат фаз: docs/architecture.md §4. Чистые функции, без побочных эффектов.
 *
 * Таблица описывает, куда ведёт событие из фазы. Переходы, которые зависят от правил счёта
 * (лимит ударов, последняя лунка), выражены условием `when`, которое вычисляет вызывающий код.
 * Пауза — флаг поверх фазы, а не фаза: см. canPause и isBlockedByPause.
 */
import type { Phase } from './types'

/** События автомата. Совпадают с именами экшенов GameActions, кроме setPaused. */
export type PhaseEvent =
  | 'startRun'
  | 'continueRun'
  | 'levelLoaded'
  | 'beginAim'
  | 'cancelAim'
  | 'shoot'
  | 'ballStopped'
  | 'outOfBounds'
  | 'respawned'
  | 'holed'
  | 'holeAnimationDone'
  | 'nextHole'
  | 'restartHole'
  | 'toMenu'

/** Условия, от которых зависит выбор ветки перехода. */
export interface TransitionContext {
  /** Удары на лунке достигли лимита (F-22). */
  limitReached?: boolean
  /** Текущая лунка — последняя в партии. */
  isLastHole?: boolean
}

/** Фазы, в которых идёт игра на лунке: из них работает «Заново» (F-25). */
export const PLAYING_PHASES: readonly Phase[] = ['aiming', 'dragging', 'rolling', 'outOfBounds']

const ALL_PHASES: readonly Phase[] = [
  'menu',
  'loading',
  'aiming',
  'dragging',
  'rolling',
  'outOfBounds',
  'holed',
  'holeResult',
  'final',
]

type Resolver = (ctx: TransitionContext) => Phase

type Table = { readonly [E in PhaseEvent]: Partial<Record<Phase, Resolver>> }

const to =
  (phase: Phase): Resolver =>
  () =>
    phase

function fromEach(phases: readonly Phase[], resolver: Resolver): Partial<Record<Phase, Resolver>> {
  return Object.fromEntries(phases.map((p) => [p, resolver]))
}

/** (событие, фаза) → резолвер новой фазы. Отсутствие записи значит «запрещено». */
export const TRANSITIONS: Table = {
  startRun: { menu: to('loading'), final: to('loading') },
  continueRun: { menu: to('loading') },
  levelLoaded: { loading: to('aiming') },
  beginAim: { aiming: to('dragging') },
  cancelAim: { dragging: to('aiming') },
  shoot: { dragging: to('rolling') },
  ballStopped: { rolling: (ctx) => (ctx.limitReached ? 'holeResult' : 'aiming') },
  outOfBounds: { rolling: to('outOfBounds') },
  // Штрафной удар после аута тоже может исчерпать лимит: тогда лунка завершается сразу.
  respawned: { outOfBounds: (ctx) => (ctx.limitReached ? 'holeResult' : 'aiming') },
  holed: { rolling: to('holed') },
  holeAnimationDone: { holed: to('holeResult') },
  nextHole: { holeResult: (ctx) => (ctx.isLastHole ? 'final' : 'loading') },
  restartHole: fromEach(PLAYING_PHASES, to('loading')),
  toMenu: fromEach(
    ALL_PHASES.filter((p) => p !== 'menu'),
    to('menu'),
  ),
}

/** Новая фаза или null, если событие в этой фазе запрещено. */
export function transition(
  phase: Phase,
  event: PhaseEvent,
  ctx: TransitionContext = {},
): Phase | null {
  const resolver = TRANSITIONS[event][phase]
  return resolver ? resolver(ctx) : null
}

export function isAllowed(phase: Phase, event: PhaseEvent): boolean {
  return TRANSITIONS[event][phase] !== undefined
}

/** Пауза включается в любой фазе, кроме прицеливания мышью и главного меню. */
export function canPause(phase: Phase): boolean {
  return phase !== 'dragging' && phase !== 'menu'
}

/**
 * События ввода игрока, которые пауза отбрасывает. Остальные проходят: «Заново» и «В меню»
 * вызываются из меню паузы, а события сцены (levelLoaded и т.п.) не должны теряться.
 */
const BLOCKED_BY_PAUSE: ReadonlySet<PhaseEvent> = new Set<PhaseEvent>([
  'beginAim',
  'shoot',
  'nextHole',
])

export function isBlockedByPause(event: PhaseEvent): boolean {
  return BLOCKED_BY_PAUSE.has(event)
}
