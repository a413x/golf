import { describe, expect, it } from 'vitest'
import { formatVsPar, strokesWord } from '../i18n/ru'
import { scoreLabel, scoreTerm, scoreTone } from './score-term'

describe('scoreTerm', () => {
  it('называет результат относительно пара', () => {
    expect(scoreTerm(1, 3)).toBe('holeInOne')
    expect(scoreTerm(2, 5)).toBe('albatross')
    expect(scoreTerm(2, 4)).toBe('eagle')
    expect(scoreTerm(2, 3)).toBe('birdie')
    expect(scoreTerm(3, 3)).toBe('par')
    expect(scoreTerm(4, 3)).toBe('bogey')
    expect(scoreTerm(5, 3)).toBe('doubleBogey')
    expect(scoreTerm(6, 3)).toBe('tripleBogey')
    expect(scoreTerm(8, 3)).toBe('over')
  })

  it('хоул-ин-уан важнее игла на паре 3', () => {
    expect(scoreTerm(1, 3)).toBe('holeInOne')
    expect(scoreLabel(1, 3)).toBe('Хоул-ин-уан!')
  })

  it('большие отклонения подписывает числом', () => {
    expect(scoreLabel(8, 3)).toBe('+5 к пару')
    expect(scoreTone(8, 3)).toBe('bad')
    expect(scoreTone(3, 3)).toBe('even')
    expect(scoreTone(2, 3)).toBe('good')
  })
})

describe('строки', () => {
  it('склоняет «удар»', () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map(strokesWord)).toEqual([
      'удар',
      'удара',
      'ударов',
      'ударов',
      'ударов',
      'удар',
      'удара',
      'ударов',
      'ударов',
    ])
  })

  it('пишет счёт относительно пара со знаком', () => {
    expect(formatVsPar(-2)).toBe('−2')
    expect(formatVsPar(0)).toBe('±0')
    expect(formatVsPar(3)).toBe('+3')
  })
})
