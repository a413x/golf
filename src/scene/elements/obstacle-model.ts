/**
 * Сборка визуальной модели препятствия из сцены GLB по описанию из каталога: узел, исключения,
 * вырезка треугольников по боксу. Исходная сцена (кэш useGLTF) не меняется.
 */
import { BufferAttribute, BufferGeometry, Mesh, Object3D, Vector3 } from 'three'
import type { ObstacleModel } from './obstacles-catalog'

/** Геометрия только из треугольников, центр которых (с учётом matrix) внутри бокса. */
export function clipGeometry(
  geometry: BufferGeometry,
  toModel: Mesh['matrixWorld'],
  clip: NonNullable<ObstacleModel['clip']>,
): BufferGeometry {
  const src = geometry.index ? geometry.toNonIndexed() : geometry
  const pos = src.getAttribute('position')
  const keep: number[] = []
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    const m = a.add(b).add(c).divideScalar(3).applyMatrix4(toModel)
    const inside =
      m.x >= clip.min[0] &&
      m.x <= clip.max[0] &&
      m.y >= clip.min[1] &&
      m.y <= clip.max[1] &&
      m.z >= clip.min[2] &&
      m.z <= clip.max[2]
    if (inside) keep.push(i)
  }
  const out = new BufferGeometry()
  for (const [name, attr] of Object.entries(src.attributes)) {
    const size = attr.itemSize
    const data = new Float32Array(keep.length * 3 * size)
    keep.forEach((start, k) => {
      for (let v = 0; v < 3; v++) {
        for (let j = 0; j < size; j++) {
          data[(k * 3 + v) * size + j] = attr.getComponent(start + v, j)
        }
      }
    })
    out.setAttribute(name, new BufferAttribute(data, size, attr.normalized))
  }
  out.computeBoundingSphere()
  return out
}

/** Новый объект по описанию модели. Геометрия общая с исходной, кроме вырезанной по clip. */
export function buildObstacleObject(scene: Object3D, def: ObstacleModel): Object3D {
  let root = scene.clone(true)
  if (def.node) {
    const node = root.getObjectByName(def.node)
    if (!node) throw new Error(`${def.path}: нет узла «${def.node}»`)
    node.removeFromParent()
    node.position.set(0, 0, 0)
    root = node
  }
  for (const name of def.exclude ?? []) root.getObjectByName(name)?.removeFromParent()

  root.updateMatrixWorld(true)
  if (def.clip) {
    const clip = def.clip
    root.traverse((o) => {
      if (o instanceof Mesh) o.geometry = clipGeometry(o.geometry, o.matrixWorld, clip)
    })
  }
  root.traverse((o) => {
    o.castShadow = true
    o.receiveShadow = true
  })

  const wrapper = new Object3D()
  wrapper.add(root)
  if (def.position) wrapper.position.set(...def.position)
  if (def.scale) wrapper.scale.set(...def.scale)
  return wrapper
}
