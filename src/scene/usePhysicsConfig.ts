import { useSyncExternalStore } from 'react'
import { getPhysicsConfig, subscribePhysicsConfig } from '../core/physics-config'

/**
 * Конфиг физики для React-пропсов (damping, трение, fov): компонент перерисуется при правке в leva.
 * В колбэках шага физики и useFrame читаем getPhysicsConfig() напрямую, без подписки.
 */
export function usePhysicsConfig() {
  return useSyncExternalStore(subscribePhysicsConfig, getPhysicsConfig)
}
