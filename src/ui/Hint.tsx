import { ru } from '../i18n/ru'

/** Ключ в sessionStorage: подсказку уже показали в этой сессии вкладки. */
const HINT_SEEN_KEY = 'golf.hintSeen'

/** Показывали ли подсказку в этой сессии. Без доступа к sessionStorage — нет (покажем ещё раз). */
export function hintSeen(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(HINT_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

/** Запомнить до конца сессии вкладки, что подсказку показали. */
export function markHintSeen(): void {
  try {
    globalThis.sessionStorage?.setItem(HINT_SEEN_KEY, '1')
  } catch {
    // Хранилище недоступно (запрещённые cookie): подсказка просто появится снова.
  }
}

export interface HintProps {
  onDismiss(): void
}

/**
 * Подсказка по управлению на первом уровне (F-52). Внизу по центру, компактная. Показывается
 * один раз за сессию вкладки: отметка в sessionStorage (GameUi).
 */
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
