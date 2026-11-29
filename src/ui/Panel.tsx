import { useEffect, useRef, type ReactNode } from 'react'

interface PanelProps {
  title: ReactNode
  children: ReactNode
  /** Полупрозрачная подложка на весь экран. */
  dim?: boolean
  wide?: boolean
}

/** Карточка-диалог по центру экрана. Фокус переносится на главную кнопку. */
export function Panel({ title, children, dim = true, wide = false }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ref.current
    const target =
      root?.querySelector<HTMLElement>('.ui-btn--primary') ??
      root?.querySelector<HTMLElement>('button, input')
    target?.focus({ preventScroll: true })
  }, [])
  return (
    <div className={`ui-overlay${dim ? ' ui-overlay--dim' : ''}`}>
      <div ref={ref} className={`ui-panel${wide ? ' ui-panel--wide' : ''}`} role="dialog">
        <h2 className="ui-panel__title">{title}</h2>
        {children}
      </div>
    </div>
  )
}
