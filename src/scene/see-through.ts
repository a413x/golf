/**
 * Полупрозрачность модели, пока мяч внутри неё (мельница, тоннели, замок): видно мяч и куда целиться.
 * Общая для препятствий (elements/Obstacle.tsx) и тайлов трассы (Level.tsx).
 */
import { BufferGeometry, Matrix4, Mesh, Vector3, type Material, type Object3D } from 'three'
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

/**
 * Отделяет от модели часть, которая станет прозрачной: треугольники, центр которых в боксе part
 * (координаты корня модели), уходят в дочернюю сетку со своей копией материала (она — в materials),
 * остальное остаётся в исходной сетке со своим материалом. Так у тоннеля прозрачен только блок,
 * а пол и бортики под ним — нет.
 */
export function splitFadePart(
  object: Object3D,
  part: SeeThroughBox,
  materials: Set<Material>,
): void {
  object.updateMatrixWorld(true)
  const toRoot = new Matrix4().copy(object.matrixWorld).invert()
  const meshes: Mesh[] = []
  object.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh)
  })
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  for (const mesh of meshes) {
    if (Array.isArray(mesh.material)) continue
    const local = toRoot.clone().multiply(mesh.matrixWorld)
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const pos = src.getAttribute('position')
    const keep: number[] = []
    const fade: number[] = []
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i)
      b.fromBufferAttribute(pos, i + 1)
      c.fromBufferAttribute(pos, i + 2)
      const center = a.add(b).add(c).divideScalar(3).applyMatrix4(local)
      const inside = insideBox(part, [center.x, center.y, center.z])
      ;(inside ? fade : keep).push(i, i + 1, i + 2)
    }
    if (fade.length === 0) continue
    const withIndex = (index: number[]) => {
      const g = new BufferGeometry()
      for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, attr)
      g.setIndex(index)
      return g
    }
    mesh.geometry = withIndex(keep)
    const material = mesh.material.clone()
    materials.add(material)
    const faded = new Mesh(withIndex(fade), material)
    faded.castShadow = mesh.castShadow
    faded.receiveShadow = mesh.receiveShadow
    mesh.add(faded)
  }
}
