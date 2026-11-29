import { ru } from '../i18n/ru'
import { Panel } from './Panel'
import { SettingsControls } from './SettingsControls'

export interface PauseMenuProps {
  onResume(): void
  onRestart(): void
  onMenu(): void
}

/** Пауза (F-51, F-74, F-75). */
export function PauseMenu({ onResume, onRestart, onMenu }: PauseMenuProps) {
  return (
    <Panel title={ru.pause.title}>
      <div className="ui-stack">
        <button className="ui-btn ui-btn--primary" onClick={onResume}>
          {ru.pause.resume}
        </button>
        <button className="ui-btn" onClick={onRestart}>
          {ru.pause.restart}
        </button>
        <button className="ui-btn" onClick={onMenu}>
          {ru.pause.menu}
        </button>
      </div>
      <hr className="ui-divider" />
      <SettingsControls />
    </Panel>
  )
}
