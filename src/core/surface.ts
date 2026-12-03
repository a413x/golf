/**
 * Трение и отскок коллайдера по его поверхности (`SurfaceMaterial`): общие для сцены (Level.tsx,
 * Obstacle.tsx) и тестовых миров.
 */
import type { SurfaceMaterial } from './colliders'
import type { PhysicsConfig } from './physics-config'

/** Бортик любого вида: в обычной группе столкновений, его видит проверка CCD. */
export const isWallMaterial = (m: SurfaceMaterial | undefined): boolean =>
  m === 'wall' || m === 'corner'

export function surfaceParams(
  material: SurfaceMaterial | undefined,
  surface: PhysicsConfig['surface'],
): { friction: number; restitution: number } {
  if (material === 'corner')
    return { friction: surface.wallFriction, restitution: surface.cornerRestitution }
  if (material === 'wall')
    return { friction: surface.wallFriction, restitution: surface.wallRestitution }
  return { friction: surface.greenFriction, restitution: surface.greenRestitution }
}
