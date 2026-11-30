import { ru } from '../i18n/ru'
import { Panel } from './Panel'
import './ui.css'

/** Есть ли WebGL 2. Проверяется до монтирования <Canvas> (N-03). */
export function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

/** Экран вместо игры, если WebGL 2 недоступен (N-03). */
export function NoWebGL() {
  return (
    <div className="ui-root">
      <Panel title={ru.noWebgl.title}>
        <p className="ui-text">{ru.noWebgl.text}</p>
      </Panel>
    </div>
  )
}
