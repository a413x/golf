import { describe, expect, it } from 'vitest'
import { MotionSchema, type Motion } from './elements/obstacle'
import type { Vec3 } from './math'
import {
  axisAngle,
  cycle,
  frac,
  motionAt,
  mulQuat,
  obstaclePose,
  pingpong,
  rotateVec,
  type Quat,
} from './obstacle-motion'

const closeVec = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9))
/** q и −q — один и тот же поворот: сравниваем по действию на векторы. */
const sameRotation = (a: Quat, b: Quat) => {
  for (const v of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ] as const) {
    closeVec(rotateVec(a, v), rotateVec(b, v))
  }
}

const rotate = (over: Partial<Extract<Motion, { type: 'rotate' }>> = {}): Motion =>
  MotionSchema.parse({ type: 'rotate', axis: 'z', period: 4, ...over })
const pp = (over: Partial<Extract<Motion, { type: 'pingpong' }>> = {}): Motion =>
  MotionSchema.parse({ type: 'pingpong', offset: [0.5, 0, 0], period: 2, ...over })

describe('вспомогательные функции', () => {
  it('frac всегда в [0, 1)', () => {
    expect(frac(2.25)).toBeCloseTo(0.25)
    expect(frac(-0.25)).toBeCloseTo(0.75)
    expect(frac(3)).toBe(0)
  })

  it('cycle учитывает период и фазу', () => {
    expect(cycle(1, 4, 0)).toBeCloseTo(0.25)
    expect(cycle(1, 4, 0.5)).toBeCloseTo(0.75)
    expect(cycle(4, 4, 0.5)).toBeCloseTo(0.5)
  })

  it('pingpong: 0 → 1 → 0, обе кривые', () => {
    for (const e of ['linear', 'sine'] as const) {
      expect(pingpong(0, e)).toBeCloseTo(0)
      expect(pingpong(0.5, e)).toBeCloseTo(1)
      expect(pingpong(0.999999, e)).toBeCloseTo(0, 4)
    }
    expect(pingpong(0.25, 'linear')).toBeCloseTo(0.5)
    expect(pingpong(0.25, 'sine')).toBeCloseTo(0.5)
    // sine медленнее у краёв, linear — равномерно.
    expect(pingpong(0.1, 'sine')).toBeLessThan(pingpong(0.1, 'linear'))
  })

  it('поворот вектора кватернионом как в three (против часовой с конца оси)', () => {
    closeVec(rotateVec(axisAngle('z', Math.PI / 2), [1, 0, 0]), [0, 1, 0])
    closeVec(rotateVec(axisAngle('y', Math.PI / 2), [0, 0, 1]), [1, 0, 0])
    closeVec(rotateVec(axisAngle('x', Math.PI / 2), [0, 1, 0]), [0, 0, 1])
  })

  it('mulQuat: сначала правый поворот, потом левый', () => {
    const q = mulQuat(axisAngle('y', Math.PI / 2), axisAngle('z', Math.PI / 2))
    // z-поворот переводит x в y, y-поворот y не меняет.
    closeVec(rotateVec(q, [1, 0, 0]), [0, 1, 0])
    // z-поворот не меняет z, y-поворот переводит z в x.
    closeVec(rotateVec(q, [0, 0, 1]), [1, 0, 0])
  })
})

describe('rotate', () => {
  it('в t = 0 без фазы — исходное положение', () => {
    const p = motionAt(rotate(), 0)
    closeVec(p.position, [0, 0, 0])
    sameRotation(p.rotation, [0, 0, 0, 1])
  })

  it('за четверть периода — четверть оборота вокруг своей оси', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      sameRotation(motionAt(rotate({ axis }), 1).rotation, axisAngle(axis, Math.PI / 2))
    }
  })

  it('фаза сдвигает цикл', () => {
    sameRotation(motionAt(rotate({ phase: 0.25 }), 0).rotation, motionAt(rotate(), 1).rotation)
  })

  it('периодичность: t и t + period дают одну позу', () => {
    for (const t of [0.3, 1.7, 13.1]) {
      sameRotation(motionAt(rotate(), t).rotation, motionAt(rotate(), t + 4).rotation)
    }
  })
})

describe('pingpong', () => {
  it('из исходного положения к offset и обратно', () => {
    closeVec(motionAt(pp(), 0).position, [0, 0, 0])
    closeVec(motionAt(pp(), 1).position, [0.5, 0, 0])
    closeVec(motionAt(pp(), 2).position, [0, 0, 0])
    closeVec(motionAt(pp({ easing: 'linear' }), 0.5).position, [0.25, 0, 0])
  })

  it('не вращается и не выходит за отрезок [0, offset]', () => {
    for (let t = 0; t < 4; t += 0.05) {
      const p = motionAt(pp({ offset: [0, 0, -1] }), t)
      sameRotation(p.rotation, [0, 0, 0, 1])
      expect(p.position[2]).toBeLessThanOrEqual(1e-12)
      expect(p.position[2]).toBeGreaterThanOrEqual(-1 - 1e-12)
    }
  })

  it('фаза и периодичность', () => {
    closeVec(motionAt(pp({ phase: 0.5 }), 0).position, [0.5, 0, 0])
    for (const t of [0.3, 1.1, 7.7]) {
      closeVec(motionAt(pp(), t).position, motionAt(pp(), t + 2).position)
    }
  })

  it('по умолчанию кривая sine, фаза 0', () => {
    const m = pp()
    expect(m.type === 'pingpong' && m.easing).toBe('sine')
    expect(m.phase).toBe(0)
  })
})

describe('obstaclePose', () => {
  it('ставит pivot в клетку и поворачивает элемент на rot', () => {
    const pose = obstaclePose({ cell: [2, 3], rot: 90, motion: rotate() }, [0, 0.8, -0.4], 0)
    // rot 90: локальное −z уходит в мировое −x.
    closeVec(pose.position, [2 - 0.4, 0.8, 3])
    sameRotation(pose.rotation, axisAngle('y', Math.PI / 2))
  })

  it('ось вращения поворачивается вместе с элементом', () => {
    const pose = obstaclePose({ cell: [0, 0], rot: 90, motion: rotate() }, [0, 0, 0], 1)
    // Четверть оборота вокруг локальной z переводит y в −x, а rot 90 переводит локальное −x в +z мира.
    closeVec(rotateVec(pose.rotation, [0, 1, 0]), [0, 0, 1])
  })

  it('смещение pingpong — в системе элемента', () => {
    const pose = obstaclePose({ cell: [1, 1], rot: 90, motion: pp() }, [0, 0, 0], 1)
    // Локальное +x (0,5 клетки) после rot 90 — мировое −z.
    closeVec(pose.position, [1, 0, 0.5])
  })

  it('детерминирована: одно время — одна поза', () => {
    const el = { cell: [0, 0] as const, rot: 180 as const, motion: rotate({ phase: 0.3 }) }
    expect(obstaclePose(el, [0, 1, 0], 2.345)).toEqual(obstaclePose(el, [0, 1, 0], 2.345))
  })
})
