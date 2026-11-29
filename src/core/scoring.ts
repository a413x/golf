/**
 * Правила счёта: пар, лимит ударов, штраф за аут, термины результата (F-20 – F-24).
 * Термины — ключи, а не строки интерфейса: перевод живёт в i18n.
 */

/** Сколько ударов сверх пара даётся, если в уровне не задан strokeLimit (F-22). */
export const DEFAULT_LIMIT_OVER_PAR = 5

/** Штрафной удар за воду или аут. */
export const OUT_OF_BOUNDS_PENALTY = 1

interface ParLevel {
  par: number
  strokeLimit?: number | undefined
}

export function strokeLimit(level: ParLevel): number {
  return level.strokeLimit ?? level.par + DEFAULT_LIMIT_OVER_PAR
}

export function isLimitReached(strokes: number, limit: number): boolean {
  return strokes >= limit
}

/** Удары после аута: удар уже засчитан в shoot, сверху штраф. */
export function withPenalty(strokes: number): number {
  return strokes + OUT_OF_BOUNDS_PENALTY
}

/**
 * Итоговый счёт лунки. При исчерпанном лимите лунка завершается со счётом, равным лимиту,
 * даже если штраф за последний аут вывел удары за лимит.
 */
export function holeScore(strokes: number, limit: number): number {
  return Math.min(strokes, limit)
}

export type ScoreTerm =
  | 'holeInOne'
  | 'condor'
  | 'albatross'
  | 'eagle'
  | 'birdie'
  | 'par'
  | 'bogey'
  | 'doubleBogey'
  | 'tripleBogey'
  /** Больше чем +3: интерфейс показывает разницу числом. */
  | 'overPar'

/** Разница с паром: отрицательная — лучше пара. */
export function toPar(strokes: number, par: number): number {
  return strokes - par
}

export function scoreTerm(strokes: number, par: number): ScoreTerm {
  if (strokes === 1) return 'holeInOne'
  const diff = toPar(strokes, par)
  if (diff <= -4) return 'condor'
  switch (diff) {
    case -3:
      return 'albatross'
    case -2:
      return 'eagle'
    case -1:
      return 'birdie'
    case 0:
      return 'par'
    case 1:
      return 'bogey'
    case 2:
      return 'doubleBogey'
    case 3:
      return 'tripleBogey'
    default:
      return 'overPar'
  }
}

export function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0)
}

/** Сумма ударов партии. */
export function runTotal(holeScores: readonly number[]): number {
  return sum(holeScores)
}

/** Пар партии: сумма паров всех уровней. */
export function runPar(levels: readonly ParLevel[]): number {
  return sum(levels.map((l) => l.par))
}
