/**
 * Телепорт (F-33, architecture §6 «Элементы трасс»): геометрия порталов, перенос мяча и проверка
 * уровня. Чистый TS, без React/three.
 *
 * Портал стоит в центре клетки. Его базис: «вперёд» — локальная +z, повёрнутая на rot вокруг
 * вертикали (как rotation.y в three, как дорожка тайла). Вход — круглая зона на высоте мяча:
 * мяч, путь которого за шаг физики задел зону, переносится в центр выхода, а его скорость
 * поворачивается из базиса входа в базис выхода (модуль сохраняется). Мяч, въехавший во вход
 * прямо, выходит прямо по стрелке выхода.
 *
 * Защита от петли: после переноса зоны входа, в которых оказался мяч (выход одного телепорта
 * может совпасть со входом другого), игнорируются, пока мяч из них не выйдет.
 */
import type { TileDef } from './colliders'
import {
  cellCenter,
  degToRad,
  FLOOR_TOP,
  parseTileType,
  rotateY,
  tileAtCell,
  type PlacedTile,
} from './course'
import type { Teleport } from './elements/teleport'
import type { Level } from './level-schema'
import type { Cell, Rotation, Vec3 } from './math'

/** Радиус зоны входа по горизонтали, м. Дорожка тайла — 0,8 м между бортиками. */
export const PORTAL_RADIUS = 0.22
/** Верх зоны входа над полом, м: мяч, перелетающий портал выше, не телепортируется. */
export const PORTAL_HEIGHT = 0.3
/** Низ зоны входа ниже пола, м: мяч на скорости проседает в сетку пола на несколько мм. */
const PORTAL_BOTTOM = -0.05

export interface PortalFrame {
  /** Центр портала на поверхности пола. */
  center: Vec3
  /** Поворот базиса портала вокруг вертикали, рад. */
  yaw: number
  /** Единичный вектор «вперёд» портала. */
  forward: Vec3
}

/** lift — подъём тайла под порталом (этажи, приподнятые тайлы). */
export function portalFrame(portal: { cell: Cell; rot: Rotation }, lift = 0): PortalFrame {
  const [x, , z] = cellCenter(portal.cell)
  const yaw = degToRad(portal.rot)
  return { center: [x, lift + FLOOR_TOP, z], yaw, forward: rotateY([0, 0, 1], yaw) }
}

/** Подъём тайла под порталом: тайл клетки на этаже портала (core/course.ts, tileAtCell). */
export function portalLift(
  tiles: readonly PlacedTile[],
  portal: { cell: Cell; level?: number },
): number {
  return tileAtCell(tiles, portal.cell, portal.level)?.position[1] ?? 0
}

/** Вектор (скорость, угловая скорость) из базиса входа в базис выхода. Модуль не меняется. */
export function toExitBasis(v: Vec3, entry: PortalFrame, exit: PortalFrame): Vec3 {
  return rotateY(v, exit.yaw - entry.yaw)
}

/** Центр мяча на выходе: центр портала выхода, мяч лежит на полу. */
export function exitPosition(exit: PortalFrame, ballRadius: number): Vec3 {
  return [exit.center[0], exit.center[1] + ballRadius, exit.center[2]]
}

/** Центр мяча внутри зоны входа портала. */
export function isInPortalZone(frame: PortalFrame, p: Vec3): boolean {
  return pathEntersPortal(frame, p, p)
}

/**
 * Центр мяча за шаг прошёл от from до to: задел ли он зону входа. Проверка отрезка, а не точки:
 * на 25 м/с мяч проходит за шаг 0,42 м — больше диаметра зоны.
 * Зона — вертикальный цилиндр радиусом PORTAL_RADIUS от PORTAL_BOTTOM до PORTAL_HEIGHT над полом.
 */
export function pathEntersPortal(frame: PortalFrame, from: Vec3, to: Vec3): boolean {
  const [cx, cy, cz] = frame.center
  const ax = from[0] - cx
  const az = from[2] - cz
  const dx = to[0] - from[0]
  const dz = to[2] - from[2]
  // Интервал t ∈ [0, 1], на котором отрезок внутри круга по горизонтали.
  let t0 = 0
  let t1 = 1
  const a = dx * dx + dz * dz
  const c = ax * ax + az * az - PORTAL_RADIUS * PORTAL_RADIUS
  if (a < 1e-12) {
    if (c > 0) return false
  } else {
    const b = 2 * (ax * dx + az * dz)
    const disc = b * b - 4 * a * c
    if (disc < 0) return false
    const sq = Math.sqrt(disc)
    t0 = Math.max(t0, (-b - sq) / (2 * a))
    t1 = Math.min(t1, (-b + sq) / (2 * a))
    if (t0 > t1) return false
  }
  // На том же интервале — по высоте.
  const y0 = cy + PORTAL_BOTTOM
  const y1 = cy + PORTAL_HEIGHT
  const ay = from[1]
  const dy = to[1] - ay
  if (Math.abs(dy) < 1e-12) return ay >= y0 && ay <= y1
  let ta = (y0 - ay) / dy
  let tb = (y1 - ay) / dy
  if (ta > tb) [ta, tb] = [tb, ta]
  return Math.max(t0, ta) <= Math.min(t1, tb)
}

/**
 * Общее состояние телепортов одного мяча: все телепорты уровня читают и пишут его,
 * чтобы перенос одним телепортом был виден остальным в том же шаге.
 */
export interface TeleportTracker {
  /** Центр мяча до шага физики; null — мяч не катится (не rolling). */
  prev: Vec3 | null
  /** Центры порталов входа, которые не срабатывают, пока мяч из них не выйдет. */
  ignored: Vec3[]
}

export function createTeleportTracker(): TeleportTracker {
  return { prev: null, ignored: [] }
}

const sameCenter = (a: Vec3, b: Vec3) => a[0] === b[0] && a[2] === b[2]

/** Мяч вышел из игнорируемых зон: они снова работают. Вызывать каждым шагом в любой фазе. */
export function releaseIgnored(tracker: TeleportTracker, ball: Vec3) {
  if (tracker.ignored.length === 0) return
  tracker.ignored = tracker.ignored.filter((c) =>
    isInPortalZone({ center: c, yaw: 0, forward: [0, 0, 1] }, ball),
  )
}

export interface TeleportJump {
  position: Vec3
  linvel: Vec3
  angvel: Vec3
  /** Для события teleport: центр входа и точка выхода. */
  from: Vec3
  to: Vec3
}

/**
 * Шаг одного телепорта после шага физики. Если мяч вошёл в портал, возвращает, куда и с какой
 * скоростью его перенести, и обновляет tracker (новая «предыдущая» позиция — точка выхода, зона
 * в точке выхода игнорируется). Иначе — null.
 *
 * @param entries центры входов всех телепортов уровня: какие из них накрывают точку выхода.
 */
export function teleportStep(
  tracker: TeleportTracker,
  teleport: Pick<Teleport, 'in' | 'out'>,
  ball: { position: Vec3; linvel: Vec3; angvel: Vec3 },
  ballRadius: number,
  entries: readonly Vec3[] = [],
  tiles: readonly PlacedTile[] = [],
): TeleportJump | null {
  const from = tracker.prev
  if (!from) return null
  const entry = portalFrame(teleport.in, portalLift(tiles, teleport.in))
  if (tracker.ignored.some((c) => sameCenter(c, entry.center))) return null
  if (!pathEntersPortal(entry, from, ball.position)) return null

  const exit = portalFrame(teleport.out, portalLift(tiles, teleport.out))
  const position = exitPosition(exit, ballRadius)
  tracker.prev = position
  tracker.ignored = [...entries, entry.center].filter((c) =>
    isInPortalZone({ center: c, yaw: 0, forward: [0, 0, 1] }, position),
  )
  return {
    position,
    linvel: toExitBasis(ball.linvel, entry, exit),
    angvel: toExitBasis(ball.angvel, entry, exit),
    from: [entry.center[0], entry.center[1] + ballRadius, entry.center[2]],
    to: position,
  }
}

/**
 * Проверка телепортов уровня. Возвращает список проблем, пустой — всё в порядке.
 * Вход и выход стоят на тайлах с полом (не на лунке и не над водой), вход не на старте,
 * вход и выход в разных клетках, id уникальны, два входа не делят одну клетку.
 */
export function validateTeleports(
  level: Pick<Level, 'id' | 'start' | 'tiles' | 'elements'>,
  catalog: Readonly<Record<string, TileDef>>,
): string[] {
  const problems: string[] = []
  const tileAt = new Map(level.tiles.map((t) => [`${t.cell[0]},${t.cell[1]}`, t]))
  const startKey = `${level.start.cell[0]},${level.start.cell[1]}`
  const ids = new Set<string>()
  const entries = new Set<string>()

  const lastWater = level.elements.findLastIndex((e) => e.kind === 'water')

  level.elements.forEach((element, i) => {
    if (element.kind !== 'teleport') return
    const name = `${level.id}: телепорт «${element.id}»`
    // Вода проверяет путь мяча за шаг; телепорт, сработавший раньше неё в том же шаге, дал бы
    // ей «путь» от входа до выхода через всю карту. Элементы шагают в порядке списка.
    if (i < lastWater) problems.push(`${name}: должен стоять в списке после воды`)
    if (ids.has(element.id)) problems.push(`${name}: id повторяется`)
    ids.add(element.id)
    const inKey = `${element.in.cell[0]},${element.in.cell[1]}`
    const outKey = `${element.out.cell[0]},${element.out.cell[1]}`
    if (inKey === outKey) problems.push(`${name}: вход и выход в одной клетке [${inKey}]`)
    if (inKey === startKey) problems.push(`${name}: вход на старте [${inKey}]`)
    if (entries.has(inKey)) problems.push(`${name}: в клетке [${inKey}] уже есть вход`)
    entries.add(inKey)
    for (const [what, k] of [
      ['вход', inKey],
      ['выход', outKey],
    ] as const) {
      const tile = tileAt.get(k)
      const def = tile && catalog[parseTileType(tile.type).base]
      if (!tile || !def) problems.push(`${name}: ${what} не на тайле [${k}]`)
      else if (def.hole) problems.push(`${name}: ${what} на лунке [${k}]`)
      else if ((def.floor ?? 'full') !== 'full') problems.push(`${name}: ${what} без пола [${k}]`)
    }
    for (const water of level.elements) {
      if (water.kind !== 'water') continue
      const x0 = Math.min(water.from[0], water.to[0])
      const x1 = Math.max(water.from[0], water.to[0])
      const z0 = Math.min(water.from[1], water.to[1])
      const z1 = Math.max(water.from[1], water.to[1])
      for (const p of [element.in, element.out]) {
        const [x, z] = p.cell
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1) {
          problems.push(`${name}: портал над водой [${x},${z}]`)
        }
      }
    }
  })
  return problems
}
