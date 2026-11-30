import { ru } from '../i18n/ru'

export interface HintProps {
  onDismiss(): void
}

/** Подсказка по управлению на первом уровне (F-52). Внизу по центру, компактная. */
export function Hint({ onDismiss }: HintProps) {
  return (
    <div className="ui-hint" role="note">
      <div className="ui-hint__mouse" aria-hidden>
        <svg viewBox="0 0 32 44">
          <rect x="2" y="2" width="28" height="40" rx="14" />
          <path d="M16 2v14M2 16h28" />
          <path className="ui-hint__lmb" d="M16 2.6A13.4 13.4 0 0 0 2.6 16H16Z" />
        </svg>
      </div>
      <div className="ui-hint__body">
        <strong>{ru.hint.title}</strong>
        <ul>
          <li>{ru.hint.aim}</li>
          <li>{ru.hint.power}</li>
          <li>{ru.hint.cancel}</li>
          <li className="ui-hint__muted">{ru.hint.camera}</li>
          <li className="ui-hint__muted">{ru.hint.overview}</li>
        </ul>
      </div>
      <button className="ui-btn ui-btn--small" onClick={onDismiss}>
        {ru.hint.dismiss}
      </button>
    </div>
  )
}
