/**
 * Мяч в петле движется плавно: за шаг физики сдвигается не дальше, чем позволяет его скорость.
 * Было (плейтест «Петли над обрывом», без бустеров): при въезде мяч прыгал вперёд до 35–60 см —
 * его ставило в начало дуги из зоны въезда и сразу на следующую точку, а шаг физики сдвигал ещё
 * раз; внутри петли жёсткая CCD у её сеток обрезала шаги, и мяч то стоял, то прыгал.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCourse } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import { DEFAULT_PHYSICS_CONFIG as C } from '../core/physics-config'
import { DT, makeCourseWorld } from './test-world'
import { TILE_CATALOG } from './tiles/catalog'

beforeAll(async () => {
  await RAPIER.init()
})

/** Допустимый лишний сдвиг за шаг сверх скорости·шаг, м: поправки по дуге и гравитация. */
const MAX_EXTRA = 0.05

describe('петля без рывков', () => {
  const level = LevelSchema.parse(levelFiles.find(([p]) => p.includes('24-caravan'))![1])
  const course = buildCourse(level, TILE_CATALOG, C.ball.radius)

  it.each([12, 14, 17, 20, 25])('удар %d м/с: въезд и проход петли плавные', (speed) => {
    const tw = makeCourseWorld(course)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
    let prev = tw.ball.translation()
    let prevV = tw.ball.linvel()
    for (let i = 0; i < 60; i++) {
      tw.step()
      const p = tw.ball.translation()
      const moved = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)
      const allowed = Math.hypot(prevV.x, prevV.y, prevV.z) * DT + MAX_EXTRA
      expect(moved, `шаг ${i}: ${JSON.stringify(p)}`).toBeLessThan(allowed)
      prev = p
      prevV = tw.ball.linvel()
    }
  })
})
