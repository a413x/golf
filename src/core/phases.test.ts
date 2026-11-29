import { describe, expect, it } from 'vitest'
import { canPause, isAllowed, isBlockedByPause, transition, type PhaseEvent } from './phases'
import type { Phase } from './types'

describe('transition', () => {
  it.each<[Phase, PhaseEvent, Phase]>([
    ['menu', 'startRun', 'loading'],
    ['final', 'startRun', 'loading'],
    ['menu', 'continueRun', 'loading'],
    ['loading', 'levelLoaded', 'aiming'],
    ['aiming', 'beginAim', 'dragging'],
    ['dragging', 'cancelAim', 'aiming'],
    ['dragging', 'shoot', 'rolling'],
    ['rolling', 'ballStopped', 'aiming'],
    ['rolling', 'outOfBounds', 'outOfBounds'],
    ['outOfBounds', 'respawned', 'aiming'],
    ['rolling', 'holed', 'holed'],
    ['holed', 'holeAnimationDone', 'holeResult'],
    ['holeResult', 'nextHole', 'loading'],
    ['final', 'toMenu', 'menu'],
  ])('%s + %s → %s', (from, event, expected) => {
    expect(transition(from, event)).toBe(expected)
  })

  it('мяч остановился при исчерпанном лимите → итог лунки', () => {
    expect(transition('rolling', 'ballStopped', { limitReached: true })).toBe('holeResult')
  })

  it('возврат после аута при исчерпанном лимите → итог лунки', () => {
    expect(transition('outOfBounds', 'respawned', { limitReached: true })).toBe('holeResult')
  })

  it('«дальше» на последней лунке → итог партии', () => {
    expect(transition('holeResult', 'nextHole', { isLastHole: true })).toBe('final')
  })

  it.each<[Phase, PhaseEvent]>([
    ['rolling', 'shoot'],
    ['rolling', 'beginAim'],
    ['aiming', 'shoot'],
    ['aiming', 'ballStopped'],
    ['menu', 'levelLoaded'],
    ['aiming', 'startRun'],
    ['final', 'continueRun'],
    ['holed', 'ballStopped'],
    ['holeResult', 'restartHole'],
    ['menu', 'toMenu'],
    ['loading', 'restartHole'],
  ])('%s + %s запрещено', (from, event) => {
    expect(transition(from, event)).toBeNull()
    expect(isAllowed(from, event)).toBe(false)
  })

  it.each<Phase>(['aiming', 'dragging', 'rolling', 'outOfBounds'])('«заново» из %s', (from) => {
    expect(transition(from, 'restartHole')).toBe('loading')
  })
})

describe('пауза', () => {
  it('не включается при прицеливании и в меню', () => {
    expect(canPause('dragging')).toBe(false)
    expect(canPause('menu')).toBe(false)
    expect(canPause('aiming')).toBe(true)
    expect(canPause('rolling')).toBe(true)
  })

  it('блокирует ввод игрока, но не «заново», «в меню» и события сцены', () => {
    expect(isBlockedByPause('beginAim')).toBe(true)
    expect(isBlockedByPause('restartHole')).toBe(false)
    expect(isBlockedByPause('toMenu')).toBe(false)
    expect(isBlockedByPause('levelLoaded')).toBe(false)
  })
})
