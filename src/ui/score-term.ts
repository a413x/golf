import { ru } from '../i18n/ru'

// TODO(волна 3): заменить на термины из core/scoring.ts трека B, здесь оставить только подписи.

export type ScoreTerm =
  | 'holeInOne'
  | 'albatross'
  | 'eagle'
  | 'birdie'
  | 'par'
  | 'bogey'
  | 'doubleBogey'
  | 'tripleBogey'
  | 'over'
  | 'under'

export function scoreTerm(strokes: number, par: number): ScoreTerm {
  if (strokes === 1) return 'holeInOne'
  const diff = strokes - par
  if (diff <= -4) return 'under'
  if (diff === -3) return 'albatross'
  if (diff === -2) return 'eagle'
  if (diff === -1) return 'birdie'
  if (diff === 0) return 'par'
  if (diff === 1) return 'bogey'
  if (diff === 2) return 'doubleBogey'
  if (diff === 3) return 'tripleBogey'
  return 'over'
}

/** Подпись результата лунки относительно пара: «Бёрди», «Пар», «+4 к пару»… */
export function scoreLabel(strokes: number, par: number): string {
  const term = scoreTerm(strokes, par)
  const diff = strokes - par
  if (term === 'over') return ru.terms.over(diff)
  if (term === 'under') return ru.terms.under(diff)
  return ru.terms[term]
}

/** Тон для оформления: лучше пара, пар, хуже пара. */
export function scoreTone(strokes: number, par: number): 'good' | 'even' | 'bad' {
  const diff = strokes - par
  if (strokes === 1 || diff < 0) return 'good'
  return diff === 0 ? 'even' : 'bad'
}
