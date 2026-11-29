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
  /** Бортики и прочее, кроме пола. */
  colliders: ColliderDef[]
  /**
   * Пол тайла. 'full' — ровный пол на всю клетку: сборка уровня объединяет такие полы соседних
   * клеток в общие боксы, чтобы мяч не подпрыгивал на стыках. 'none' — пола нет.
   * По умолчанию 'full'.
   */
  floor?: 'full' | 'none'
  /** Тайл с лункой: пол строится с проёмом, под ним стакан и сенсор. position — центр лунки на полу. */
  hole?: { position: Vec3 }
}
