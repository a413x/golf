import type { LevelElement } from '../../core/level-schema'
import type { ElementContext, ElementModule } from './types'

/** Все модули элементов: файлы *.element.tsx в этой папке. */
const modules = import.meta.glob<ElementModule>('./*.element.tsx', {
  eager: true,
  import: 'elementModule',
})

const byKind = new Map<LevelElement['kind'], ElementModule>(
  Object.values(modules).map((m) => [m.kind, m]),
)

/** Элементы уровня. Элемент, для которого ещё нет модуля, пропускается с предупреждением. */
export function Elements({ ctx }: { ctx: ElementContext }) {
  return (
    <>
      {ctx.level.elements.map((element, i) => {
        const mod = byKind.get(element.kind)
        if (!mod) {
          if (import.meta.env.DEV) console.warn(`Нет модуля для элемента «${element.kind}»`)
          return null
        }
        const { Component } = mod
        return <Component key={`${ctx.level.id}:${i}`} element={element as never} ctx={ctx} />
      })}
    </>
  )
}
