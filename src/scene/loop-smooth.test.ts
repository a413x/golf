/**
 * Мяч в петле движется плавно: за шаг физики сдвигается не дальше, чем позволяет его скорость.
 * Было (плейтест «Петли над обрывом», без бустеров): при въезде мяч прыгал вперёд до 35–60 см —
 * его ставило в начало дуги из зоны въезда и сразу на следующую точку, а шаг физики сдвигал ещё
 * раз; внутри петли жёсткая CCD у её сеток обрезала шаги, и мяч то стоял, то прыгал. Медленный мяч,
 * не прошедший петлю, отпускался и катился обратно по её сетке рывками.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCourse } from '../core/course'
import { LevelSchema } from '../core/level-schema'
import { levelFiles } from '../core/levels'
import { LOOP } from '../core/loop'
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

  // Медленный мяч не проходит петлю: в нижней половине он разворачивается по дуге, сорвавшийся
  // сверху подхватывается на полу петли — раньше он отпускался и катился по её сетке рывками.
  it.each([5, 6, 7, 8, 9, 10, 12, 14, 17, 20, 25])('удар %d м/с: петля без рывков', (speed) => {
    const tw = makeCourseWorld(course)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
    let prev = tw.ball.translation()
    let prevV = tw.ball.linvel()
    for (let i = 0; i < 240; i++) {
      tw.step()
      const p = tw.ball.translation()
      const moved = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)
      const allowed = Math.hypot(prevV.x, prevV.y, prevV.z) * DT + MAX_EXTRA
      expect(moved, `шаг ${i}: ${JSON.stringify(p)}`).toBeLessThan(allowed)
      prev = p
      prevV = tw.ball.linvel()
    }
  })

  // Мяч, остановившийся в нижней половине петли, едет обратно по её дуге (ведение кода), а не по
  // сетке петли: на сетке он подскакивал на гранях и уходил от окружности пола на 2 см.
  it.each([5, 6, 7, 8])('удар %d м/с: остановившийся в петле мяч съезжает по её дуге', (speed) => {
    const loop = course.loops[0]!
    const r = LOOP.floorRadius - C.ball.radius
    const tw = makeCourseWorld(course)
    for (let i = 0; i < 5; i++) tw.step()
    tw.ball.setLinvel({ x: 0, y: 0, z: speed }, true)
    for (let i = 0; i < 240; i++) {
      tw.step()
      const p = tw.ball.translation()
      const lz = p.z - loop.origin[2]
      const dy = p.y - loop.origin[1] - LOOP.centerY
      const d = Math.hypot(lz, dy)
      // На полу петли, выше зоны въезда.
      if (lz > 0.4 && d > r - 0.03)
        expect(Math.abs(d - r), `шаг ${i}: ${JSON.stringify(p)}`).toBeLessThan(0.015)
    }
  })
})
