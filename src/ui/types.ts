/**
 * Данные, которые UI получает помимо GameState. Их собирает адаптер GameUiConnected
 * из наборов лунок (core/levels.ts) и сохранения (stores/game.ts → recordsStore).
 */
export interface CourseHole {
  id: string
  name: string
  par: number
}

/** Набор лунок («уровень») для меню. */
export interface MenuSet {
  id: string
  name: string
  description?: string | undefined
  holes: number
  par: number
  unlocked: boolean
  completed: boolean
  /** Лучшая сумма ударов за партию этого набора. */
  bestRun: number | null
  /** Незаконченная партия: номер лунки (с 0), с которой продолжить, или null. */
  savedLevelIndex: number | null
}

export interface UiRecords {
  sets: readonly MenuSet[]
  /** Лучшая сумма текущего набора (показывается в FinalCard). */
  bestRun: number | null
  /** Только что сыгранная партия побила рекорд набора. */
  newRecord: boolean
  /** Индекс набора, который открыла только что сыгранная партия, или null. */
  unlockedSetIndex: number | null
}
