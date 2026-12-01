/**
 * Полупрозрачность модели, пока мяч внутри неё (мельница, тоннели, замок): видно мяч и куда целиться.
 * Общая для препятствий (elements/Obstacle.tsx) и тайлов трассы (Level.tsx).
 */
import type { Material, Mesh, Object3D } from 'three'
import type { Vec3 } from '../core/math'

export const SEE_THROUGH_OPACITY = 0.25
const SEE_THROUGH_SHARPNESS = 8

/** Бокс в локальных координатах модели. */
export interface SeeThroughBox {
  min: Vec3
  max: Vec3
}

export const insideBox = (box: SeeThroughBox, [x, y, z]: Vec3) =>
  x >= box.min[0] &&
  x <= box.max[0] &&
  y >= box.min[1] &&
  y <= box.max[1] &&
  z >= box.min[2] &&
  z <= box.max[2]

/**
 * Свои копии материалов модели: прозрачность не должна задеть другие модели из того же GLB.
 * Копии складываются в materials.
 */
export function ownMaterials(object: Object3D, materials: Set<Material>): void {
  object.traverse((child) => {
    const mesh = child as Mesh
    if (!mesh.isMesh) return
    const own = Array.isArray(mesh.material)
      ? mesh.material.map((m) => m.clone())
      : mesh.material.clone()
    mesh.material = own
    for (const m of Array.isArray(own) ? own : [own]) materials.add(m)
  })
}

/** Плавно ведёт прозрачность материалов к цели; state.opacity хранит текущее значение. */
export function fadeMaterials(
  materials: Iterable<Material>,
  state: { opacity: number },
  inside: boolean,
  dt: number,
): void {
  const target = inside ? SEE_THROUGH_OPACITY : 1
  state.opacity +=
    (target - state.opacity) * (1 - Math.exp(-SEE_THROUGH_SHARPNESS * Math.min(dt, 0.1)))
  const opaque = state.opacity > 0.99
  for (const m of materials) {
    m.transparent = !opaque
    m.depthWrite = opaque
    m.opacity = opaque ? 1 : state.opacity
  }
}
