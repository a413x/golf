/**
 * Мяч не взлетает от бортика. Катящийся мяч вращается, и при ударе о бортик трение в точке контакта
 * переводит вращение в скорость вверх: на 25 м/с — до 2 м/с, мяч подлетал выше бортика и улетал
 * за трассу (плейтест: поворот после петли в «Петле»). Если мяч перед шагом катился по полу, а за шаг
 * резко сменил направление по горизонтали (отскок от бортика) и набрал скорость вверх, рост
 * вертикальной скорости гасится. Контакты после шага не годятся: жёсткая CCD к концу шага уже
 * уводит мяч от бортика. Горки, трамплины и кочки направление по горизонтали почти не меняют —
 * подбрасывают мяч честно.
 */
import type RAPIER from '@dimforge/rapier3d-compat'

type Rapier = typeof RAPIER

/** Зазор под мячом, в пределах которого он считается катящимся, м. */
const GROUND_GAP = 0.02
/**
 * Рост вертикальной скорости за шаг, который ещё не трогаем, м/с: подскок до 1 м/с поднимает мяч
 * на ~5 см, за бортик он не вылетит, а энергию на подскок теряет как раньше (на «Трамплине» мяч без
 * этой потери откатывался от конца лунки обратно в обрыв).
 */
const HOP_TOLERANCE = 1
/** Поворот скорости по горизонтали за шаг, начиная с которого это отскок от бортика: cos 20°. */
const TURN_COS = Math.cos((20 * Math.PI) / 180)
/** Медленнее этого по горизонтали направление не сравниваем, м/с. */
const MIN_SPEED = 1

export interface WallHopGuard {
  /** Перед шагом физики (после всех правок скорости). */
  before(world: RAPIER.World, body: RAPIER.RigidBody): void
  /** После шага физики. */
  after(body: RAPIER.RigidBody): void
}

export function createWallHopGuard(rapier: Rapier, radius: number): WallHopGuard {
  const down = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  let grounded = false
  let v0 = { x: 0, y: 0, z: 0 }
  return {
    before(world, body) {
      down.origin = body.translation()
      grounded =
        world.castRay(down, radius + GROUND_GAP, true, undefined, undefined, undefined, body) !==
        null
      const v = body.linvel()
      v0 = { x: v.x, y: v.y, z: v.z }
    },
    after(body) {
      if (!grounded) return
      const v = body.linvel()
      const limit = Math.max(v0.y, 0)
      if (v.y <= limit + HOP_TOLERANCE) return
      const h0 = Math.hypot(v0.x, v0.z)
      const h1 = Math.hypot(v.x, v.z)
      if (h0 < MIN_SPEED || h1 < MIN_SPEED) return
      if ((v0.x * v.x + v0.z * v.z) / (h0 * h1) > TURN_COS) return
      body.setLinvel({ x: v.x, y: limit, z: v.z }, true)
    },
  }
}
