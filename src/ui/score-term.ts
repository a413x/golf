import { scoreTerm, toPar } from '../core/scoring'
import { ru } from '../i18n/ru'

/** Подпись результата лунки относительно пара: «Бёрди», «Пар», «+4 к пару»… Термин — из core/scoring. */
export function scoreLabel(strokes: number, par: number): string {
  const term = scoreTerm(strokes, par)
  const diff = toPar(strokes, par)
  if (term === 'overPar') return ru.terms.over(diff)
  if (term === 'condor') return ru.terms.under(diff)
  return ru.terms[term]
}

/** Тон для оформления: лучше пара, пар, хуже пара. */
export function scoreTone(strokes: number, par: number): 'good' | 'even' | 'bad' {
  const diff = toPar(strokes, par)
  if (strokes === 1 || diff < 0) return 'good'
  return diff === 0 ? 'even' : 'bad'
}
