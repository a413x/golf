/**
 * КОНТРАКТ элементов трасс в сцене (вода, препятствия, бустеры, телепорты).
 * Меняется только отдельным коммитом в main: на него опираются параллельные треки.
 *
 * Каждый элемент — свой файл `src/scene/elements/<kind>.element.tsx`, который экспортирует
 * `elementModule: ElementModule<'<kind>'>`. Elements.tsx подхватывает такие файлы сам
 * (import.meta.glob), поэтому новый элемент не требует правок в общих файлах.
 */
import type { ComponentType } from 'react'
import type { Course } from '../../core/course'
import type { Level, LevelElement } from '../../core/level-schema'
import type { Vec3 } from '../../core/math'
import type { BallHandle } from '../ball-handle'

export interface ElementContext {
  level: Level
  course: Course
  ball: BallHandle
  /**
   * Время уровня в секундах: сумма шагов физики с загрузки лунки. Не идёт на паузе,
   * обнуляется при каждой загрузке (F-34). Читать в useBeforePhysicsStep / useFrame.
   */
  levelTime(): number
  /**
   * Мяч попал в воду или иначе вылетел с трассы. Сцена сама шлёт событие в шину,
   * вызывает outOfBounds() store и возвращает мяч. Вызывать только в фазе rolling.
   */
  ballLost(reason: 'water' | 'outOfBounds', position: Vec3): void
}

export type ElementOf<K extends LevelElement['kind']> = Extract<LevelElement, { kind: K }>

export interface ElementProps<K extends LevelElement['kind']> {
  element: ElementOf<K>
  ctx: ElementContext
}

export interface ElementModule<K extends LevelElement['kind'] = LevelElement['kind']> {
  kind: K
  /** Рендерится внутри <Physics>: можно создавать RigidBody, коллайдеры и сенсоры. */
  Component: ComponentType<ElementProps<K>>
}
