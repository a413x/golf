/**
 * КОНТРАКТ. Меняется только отдельным коммитом в main.
 * Коллайдеры тайлов описываются примитивами отдельно от моделей: docs/architecture.md §6.
 * Координаты — локальные координаты тайла, до поворота.
 */
import type { Vec3 } from './math'

export type SurfaceMaterial = 'green' | 'wall'

export type ColliderDef =
  | {
      shape: 'box'
      /** Полные размеры, не половинные. */
      size: Vec3
      position: Vec3
      /** Эйлеровы углы в радианах, порядок XYZ. Нужны для горок. */
      rotation?: Vec3
      material?: SurfaceMaterial
    }
  | {
      shape: 'cylinder'
      radius: number
      height: number
      position: Vec3
      material?: SurfaceMaterial
    }

export interface TileDef {
  /** Путь к GLB относительно public/. */
  model: string
  colliders: ColliderDef[]
  /** Тайл с лункой: в нём строится стакан и сенсор. */
  hole?: { position: Vec3 }
}
