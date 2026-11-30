/** Модуль элемента «движущееся препятствие» (F-31): сцена в Obstacle.tsx. */
import { ObstacleElement } from './Obstacle'
import type { ElementModule } from './types'

export const elementModule: ElementModule<'obstacle'> = {
  kind: 'obstacle',
  Component: ObstacleElement,
}
