import { describe, expect, it } from 'vitest'
import {
  holeScore,
  isLimitReached,
  runPar,
  runTotal,
  scoreTerm,
  strokeLimit,
  toPar,
  withPenalty,
  type ScoreTerm,
} from './scoring'

describe('лимит ударов', () => {
  it('по умолчанию пар + 5', () => {
    expect(strokeLimit({ par: 3 })).toBe(8)
  })

  it('берётся из уровня, если задан', () => {
    expect(strokeLimit({ par: 3, strokeLimit: 6 })).toBe(6)
  })

  it('достигается на лимите', () => {
    expect(isLimitReached(7, 8)).toBe(false)
    expect(isLimitReached(8, 8)).toBe(true)
    expect(isLimitReached(9, 8)).toBe(true)
  })

  it('счёт лунки не больше лимита', () => {
    expect(holeScore(4, 8)).toBe(4)
    expect(holeScore(9, 8)).toBe(8)
  })
})

describe('штраф', () => {
  it('аут добавляет один удар', () => {
    expect(withPenalty(2)).toBe(3)
  })
})

describe('термины', () => {
  it.each<[number, number, ScoreTerm]>([
    [1, 3, 'holeInOne'],
    [1, 1, 'holeInOne'],
    [1, 5, 'holeInOne'],
    [2, 6, 'condor'],
    [2, 5, 'albatross'],
    [2, 4, 'eagle'],
    [2, 3, 'birdie'],
    [3, 3, 'par'],
    [4, 3, 'bogey'],
    [5, 3, 'doubleBogey'],
    [6, 3, 'tripleBogey'],
    [7, 3, 'overPar'],
  ])('%i ударов на пар %i → %s', (strokes, par, term) => {
    expect(scoreTerm(strokes, par)).toBe(term)
  })

  it('разница с паром', () => {
    expect(toPar(2, 3)).toBe(-1)
    expect(toPar(5, 3)).toBe(2)
  })
})

describe('партия', () => {
  it('сумма и пар', () => {
    expect(runTotal([2, 3, 4])).toBe(9)
    expect(runTotal([])).toBe(0)
    expect(runPar([{ par: 2 }, { par: 3 }, { par: 4, strokeLimit: 7 }])).toBe(9)
  })
})
