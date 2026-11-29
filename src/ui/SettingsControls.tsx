import { useId, type CSSProperties } from 'react'
import { ru } from '../i18n/ru'
import { useSettings } from '../stores/settings'

/** Громкость, mute и «уменьшить движение» (F-74, F-75). Общие для паузы и меню. */
export function SettingsControls() {
  const s = useSettings()
  const volumeId = useId()
  const percent = Math.round(s.volume * 100)
  return (
    <div className="ui-settings">
      <div className="ui-settings__row">
        <label htmlFor={volumeId}>{ru.settings.volume}</label>
        <span className="ui-settings__value">{s.muted ? '—' : `${percent}%`}</span>
      </div>
      <input
        id={volumeId}
        className="ui-range"
        type="range"
        min={0}
        max={100}
        step={5}
        value={percent}
        style={{ '--fill': `${s.muted ? 0 : percent}%` } as CSSProperties}
        onChange={(e) => s.setVolume(Number(e.target.value) / 100)}
      />
      <label className="ui-toggle">
        <input type="checkbox" checked={s.muted} onChange={(e) => s.setMuted(e.target.checked)} />
        <span className="ui-toggle__track" aria-hidden />
        <span>{ru.settings.mute}</span>
      </label>
      <label className="ui-toggle">
        <input
          type="checkbox"
          checked={s.reduceMotion}
          onChange={(e) => s.setReduceMotion(e.target.checked)}
        />
        <span className="ui-toggle__track" aria-hidden />
        <span>
          {ru.settings.reduceMotion}
          <small>{ru.settings.reduceMotionHint}</small>
        </span>
      </label>
    </div>
  )
}
