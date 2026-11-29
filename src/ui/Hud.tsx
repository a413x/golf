import { ru } from '../i18n/ru'

export interface HudProps {
  /** Номер лунки с 1. */
  hole: number
  totalHoles: number
  par: number
  strokes: number
  onPause(): void
  onRestart(): void
  /** Кнопки недоступны, например во время прицеливания. */
  controlsDisabled?: boolean
}

/** HUD (F-20, F-25): номер лунки, пар, удары. Прижат к верхним углам, трассу не перекрывает (N-02). */
export function Hud({
  hole,
  totalHoles,
  par,
  strokes,
  onPause,
  onRestart,
  controlsDisabled,
}: HudProps) {
  const overPar = strokes > par
  return (
    <div className="ui-hud">
      <div className="ui-hud__score" aria-live="polite">
        <div className="ui-hud__cell">
          <span className="ui-hud__label">{ru.hud.hole}</span>
          <span className="ui-hud__value">
            {hole}
            <small>/{totalHoles}</small>
          </span>
        </div>
        <div className="ui-hud__cell">
          <span className="ui-hud__label">{ru.hud.par}</span>
          <span className="ui-hud__value">{par}</span>
        </div>
        <div className={`ui-hud__cell ui-hud__cell--strokes${overPar ? ' is-over' : ''}`}>
          <span className="ui-hud__label">{ru.hud.strokes}</span>
          <span className="ui-hud__value" key={strokes}>
            {strokes}
          </span>
        </div>
      </div>
      <div className="ui-hud__buttons">
        <button
          className="ui-icon-btn"
          onClick={onRestart}
          disabled={controlsDisabled}
          title={ru.hud.restart}
          aria-label={ru.hud.restart}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 12a8 8 0 1 0 2.4-5.7" />
            <path d="M4 4v4.5h4.5" />
          </svg>
        </button>
        <button
          className="ui-icon-btn"
          onClick={onPause}
          disabled={controlsDisabled}
          title={ru.hud.pause}
          aria-label={ru.hud.pause}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M9 6v12M15 6v12" />
          </svg>
        </button>
      </div>
    </div>
  )
}

/** Короткое сообщение под HUD: загрузка, аут, «в лунке». */
export function Toast({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warn' | 'good' }) {
  return (
    <div className={`ui-toast ui-toast--${tone}`} role="status">
      {text}
    </div>
  )
}
