import { describe, expect, it } from 'vitest'
import { TILE_CATALOG } from '../scene/tiles/catalog'
import { FLOOR_TOP } from './course'
import type { Teleport } from './elements/teleport'
import { LevelSchema, type Level } from './level-schema'
import { levelFiles } from './levels'
import type { Vec3 } from './math'
import {
  createTeleportTracker,
  exitPosition,
  isInPortalZone,
  pathEntersPortal,
  portalFrame,
  PORTAL_RADIUS,
  releaseIgnored,
  teleportStep,
  toExitBasis,
  validateTeleports,
} from './teleport'

const R = 0.05
const Y = FLOOR_TOP + R
const len = (v: Vec3) => Math.hypot(...v)

const tp = (inRot: Teleport['in']['rot'], outRot: Teleport['out']['rot']) =>
  ({
    in: { cell: [0, 2], rot: inRot },
    out: { cell: [3, 0], rot: outRot },
  }) as const

describe('базис портала', () => {
  it('rot 0 — вперёд +z, rot 90 — +x, как дорожка тайла', () => {
    expect(portalFrame({ cell: [1, 2], rot: 0 }).forward).toEqual([0, 0, 1])
    expect(portalFrame({ cell: [1, 2], rot: 90 }).forward).toEqual([1, 0, 0])
    expect(portalFrame({ cell: [1, 2], rot: 180 }).forward).toEqual([0, 0, -1])
    expect(portalFrame({ cell: [1, 2], rot: 270 }).forward).toEqual([-1, 0, 0])
    expect(portalFrame({ cell: [1, 2], rot: 0 }).center).toEqual([1, FLOOR_TOP, 2])
  })

  it.each([0, 90, 180, 270] as const)('вперёд во вход (rot %d) → вперёд из выхода', (inRot) => {
    for (const outRot of [0, 90, 180, 270] as const) {
      const entry = portalFrame({ cell: [0, 0], rot: inRot })
      const exit = portalFrame({ cell: [5, 5], rot: outRot })
      const v: Vec3 = [entry.forward[0] * 7, -0.3, entry.forward[2] * 7]
      const out = toExitBasis(v, entry, exit)
      expect(out[0]).toBeCloseTo(exit.forward[0] * 7)
      expect(out[1]).toBeCloseTo(-0.3)
      expect(out[2]).toBeCloseTo(exit.forward[2] * 7)
    }
  })

  it('косой вход: угол к оси портала и модуль сохраняются', () => {
    const entry = portalFrame({ cell: [0, 0], rot: 0 })
    const exit = portalFrame({ cell: [0, 0], rot: 90 })
    // 30° вправо от оси входа (к +x) → 30° от оси выхода (+x) в ту же сторону (к −z).
    const v: Vec3 = [Math.sin(Math.PI / 6) * 4, 0, Math.cos(Math.PI / 6) * 4]
    const out = toExitBasis(v, entry, exit)
    expect(len(out)).toBeCloseTo(4)
    expect(out[0]).toBeCloseTo(Math.cos(Math.PI / 6) * 4)
    expect(out[2]).toBeCloseTo(-Math.sin(Math.PI / 6) * 4)
  })

  it('мяч выходит из центра портала выхода, на полу', () => {
    expect(exitPosition(portalFrame({ cell: [3, -1], rot: 90 }), R)).toEqual([3, Y, -1])
  })
})

describe('зона входа', () => {
  const f = portalFrame({ cell: [0, 0], rot: 0 })

  it('точка внутри и снаружи', () => {
    expect(isInPortalZone(f, [0, Y, 0])).toBe(true)
    expect(isInPortalZone(f, [PORTAL_RADIUS - 0.01, Y, 0])).toBe(true)
    expect(isInPortalZone(f, [PORTAL_RADIUS + 0.01, Y, 0])).toBe(false)
    // Мяч перелетает портал выше арки.
    expect(isInPortalZone(f, [0, FLOOR_TOP + 0.5, 0])).toBe(false)
  })

  it('быстрый мяч, перескочивший зону за шаг, всё равно в неё попал', () => {
    expect(pathEntersPortal(f, [0, Y, -0.3], [0, Y, 0.3])).toBe(true)
    expect(pathEntersPortal(f, [0.3, Y, -0.3], [0.3, Y, 0.3])).toBe(false)
  })

  it('отрезок задевает зону по горизонтали, но выше неё — нет', () => {
    expect(pathEntersPortal(f, [0, 0.6, -0.3], [0, 0.5, 0.3])).toBe(false)
    // Падает в портал сверху.
    expect(pathEntersPortal(f, [0, 0.6, 0], [0, Y, 0])).toBe(true)
  })
})

describe('teleportStep', () => {
  const ball = (position: Vec3, linvel: Vec3 = [0, 0, 5]) => ({
    position,
    linvel,
    angvel: [5 / R, 0, 0] as Vec3,
  })

  it('без предыдущей позиции (не rolling) не срабатывает', () => {
    const t = createTeleportTracker()
    expect(teleportStep(t, tp(0, 90), ball([0, Y, 2]), R)).toBeNull()
  })

  it('переносит мяч и поворачивает скорость и вращение', () => {
    const t = createTeleportTracker()
    t.prev = [0, Y, 1.7]
    const jump = teleportStep(t, tp(0, 90), ball([0, Y, 1.9]), R)!
    expect(jump.position).toEqual([3, Y, 0])
    expect(jump.linvel[0]).toBeCloseTo(5)
    expect(jump.linvel[2]).toBeCloseTo(0)
    // Вращение качения вокруг +x при движении по +z → вокруг −z при движении по +x.
    expect(jump.angvel[2]).toBeCloseTo(-5 / R)
    expect(jump.from).toEqual([0, Y, 2])
    expect(jump.to).toEqual([3, Y, 0])
    expect(t.prev).toEqual(jump.position)
  })

  it('выход, совпадающий со входом другого телепорта, не срабатывает, пока мяч в нём', () => {
    const a = { in: { cell: [0, 2], rot: 0 }, out: { cell: [3, 0], rot: 0 } } as const
    const b = { in: { cell: [3, 0], rot: 0 }, out: { cell: [0, 2], rot: 180 } } as const
    const entries: Vec3[] = [portalFrame(a.in).center, portalFrame(b.in).center]
    const t = createTeleportTracker()
    t.prev = [0, Y, 1.7]
    const jump = teleportStep(t, a, ball([0, Y, 1.9]), R, entries)!
    expect(jump).not.toBeNull()
    // Тот же шаг: телепорт b видит мяч уже в своём входе — игнорирует.
    expect(teleportStep(t, b, ball(jump.position), R, entries)).toBeNull()
    // Мяч катится из зоны: пока внутри — игнор держится.
    t.prev = [3, Y, 0]
    releaseIgnored(t, t.prev)
    expect(teleportStep(t, b, ball([3, Y, 0.1]), R, entries)).toBeNull()
    t.prev = [3, Y, 0.1]
    releaseIgnored(t, t.prev)
    expect(teleportStep(t, b, ball([3, Y, 0.2]), R, entries)).toBeNull()
    // Вышел — снова работает: вернулся назад в портал b.
    t.prev = [3, Y, 0.3]
    releaseIgnored(t, t.prev)
    expect(t.ignored).toEqual([])
    expect(teleportStep(t, b, ball([3, Y, 0.15], [0, 0, -2]), R, entries)).not.toBeNull()
  })
})

describe('validateTeleports', () => {
  const base: Level = LevelSchema.parse({
    version: 1,
    id: 't',
    name: 't',
    par: 2,
    start: { cell: [0, 0] },
    tiles: [
      { type: 'end', cell: [0, 0], rot: 180 },
      { type: 'straight', cell: [0, 1] },
      { type: 'end', cell: [0, 2] },
      { type: 'straight', cell: [3, 0] },
      { type: 'hole-round', cell: [3, 1] },
    ],
    elements: [
      { kind: 'teleport', id: 'a', in: { cell: [0, 2], rot: 0 }, out: { cell: [3, 0], rot: 0 } },
    ],
  })
  const withTp = (in_: [number, number], out: [number, number], extra: object[] = []) =>
    LevelSchema.parse({
      ...base,
      elements: [
        { kind: 'teleport', id: 'a', in: { cell: in_, rot: 0 }, out: { cell: out, rot: 0 } },
        ...extra,
      ],
    })

  it('правильный телепорт проходит', () => {
    expect(validateTeleports(base, TILE_CATALOG)).toEqual([])
  })

  it('ловит порталы на старте, на лунке, вне трассы, в одной клетке, над водой', () => {
    expect(validateTeleports(withTp([0, 0], [3, 0]), TILE_CATALOG)).toHaveLength(1)
    expect(validateTeleports(withTp([0, 2], [3, 1]), TILE_CATALOG)).toHaveLength(1)
    expect(validateTeleports(withTp([5, 5], [3, 0]), TILE_CATALOG)).toHaveLength(1)
    expect(validateTeleports(withTp([0, 2], [0, 2]), TILE_CATALOG)).toHaveLength(1)
    const water = LevelSchema.parse({
      ...base,
      elements: [{ kind: 'water', from: [3, 0], to: [3, 0] }, ...base.elements],
    })
    expect(validateTeleports(water, TILE_CATALOG)).toEqual([
      't: телепорт «a»: портал над водой [3,0]',
    ])
    const dup = {
      kind: 'teleport',
      id: 'a',
      in: { cell: [0, 2], rot: 0 },
      out: { cell: [0, 1], rot: 0 },
    }
    expect(validateTeleports(withTp([0, 2], [3, 0], [dup]), TILE_CATALOG)).toHaveLength(2)
    const pond = { kind: 'water', from: [1, 0], to: [1, 2] }
    expect(validateTeleports(withTp([0, 2], [3, 0], [pond]), TILE_CATALOG)).toEqual([
      't: телепорт «a»: должен стоять в списке после воды',
    ])
  })

  it.each(levelFiles)('%s: телепорты уровня стоят правильно', (_, data) => {
    expect(validateTeleports(LevelSchema.parse(data), TILE_CATALOG)).toEqual([])
  })
})
