import { describe, expect, it } from 'vitest'
import {
  CCD_PROBE_GROUPS,
  collisionGroupsFor,
  DEFAULT_COLLISION_GROUPS,
  FLOOR_COLLISION_GROUPS,
} from './collision-groups'

/** Проверка пары групп Rapier: членство одной пересекается с фильтром другой и наоборот. */
const interacts = (a: number, b: number) =>
  ((a >>> 16) & (b & 0xffff)) !== 0 && ((b >>> 16) & (a & 0xffff)) !== 0

describe('группы столкновений', () => {
  it('группы коллайдера трассы — всегда ненулевое число (undefined обнуляет группы в r3-rapier)', () => {
    for (const m of ['wall', 'green', undefined] as const) {
      const g = collisionGroupsFor(m)
      expect(typeof g).toBe('number')
      expect(g).not.toBe(0)
    }
  })

  it('мяч (группы по умолчанию) сталкивается и с бортиками, и с полом', () => {
    expect(interacts(DEFAULT_COLLISION_GROUPS, collisionGroupsFor('wall'))).toBe(true)
    expect(interacts(DEFAULT_COLLISION_GROUPS, collisionGroupsFor('green'))).toBe(true)
  })

  it('проверка CCD видит бортики, но не видит пол', () => {
    expect(interacts(CCD_PROBE_GROUPS, collisionGroupsFor('wall'))).toBe(true)
    expect(interacts(CCD_PROBE_GROUPS, FLOOR_COLLISION_GROUPS)).toBe(false)
  })
})
