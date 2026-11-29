/**
 * Данные, которые UI получает помимо GameState. В волне 3 их собирает адаптер
 * из levels (core/levels.ts) и сохранения (core/save.ts).
 */
export interface CourseHole {
  id: string
  name: string
  par: number
}

export interface UiRecords {
  /** Лучшая сумма ударов за партию на текущем наборе уровней. */
  bestRun: number | null
  /** Незаконченная партия в сохранении: от неё зависит подпись кнопки «Играть». */
  savedRun: { levelIndex: number } | null
  /** Только что сыгранная партия побила рекорд (показывается в FinalCard). */
  newRecord: boolean
}
