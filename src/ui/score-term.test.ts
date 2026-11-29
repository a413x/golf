import { describe, expect, it } from 'vitest'
import { formatVsPar, strokesWord } from '../i18n/ru'
import { scoreLabel, scoreTone } from './score-term'

describe('scoreLabel', () => {
  it('хоул-ин-уан важнее игла на паре 3', () => {
    expect(scoreLabel(1, 3)).toBe('Хоул-ин-уан!')
  })

  it('подписывает термины из core/scoring', () => {
    expect(scoreLabel(2, 3)).toBe('Бёрди')
    expect(scoreLabel(3, 3)).toBe('Пар')
    expect(scoreLabel(4, 3)).toBe('Богги')
    expect(scoreLabel(2, 6)).toBe('-4 к пару')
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
