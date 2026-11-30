import { useState } from 'react'
import { ru } from '../i18n/ru'
import { Panel } from './Panel'
import { LevelSelect } from './LevelSelect'
import { SettingsControls } from './SettingsControls'
import type { MenuSet } from './types'

export interface MainMenuProps {
  /** Наборы лунок («уровни») по порядку. */
  sets: readonly MenuSet[]
  /** Играть набор: продолжить сохранённую партию или начать новую. */
  onPlay(setIndex: number): void
  /** Начать набор заново, бросив сохранённую партию. */
  onNewRun(setIndex: number): void
}

type View = 'main' | 'levels' | 'settings' | 'about'

/** Стартовый экран (F-50), выбор уровня и «Об игре» с атрибуцией (N-41). */
export function MainMenu({ sets, onPlay, onNewRun }: MainMenuProps) {
  const [view, setView] = useState<View>('main')
  const back = (
    <button className="ui-btn ui-btn--ghost" onClick={() => setView('main')}>
      {ru.menu.back}
    </button>
  )

  if (view === 'settings') {
    return (
      <Panel title={ru.menu.settings}>
        <SettingsControls />
        <div className="ui-actions">{back}</div>
      </Panel>
    )
  }

  if (view === 'about') {
    return (
      <Panel title={ru.about.title} wide>
        <p className="ui-text">{ru.about.text}</p>
        <h3 className="ui-subtitle">{ru.about.credits}</h3>
        <ul className="ui-credits">
          {ru.about.assets.map((a) => (
            <li key={a.what}>
              <span>{a.what}</span>
              <strong>{a.who}</strong>
              <em>{a.license}</em>
            </li>
          ))}
        </ul>
        <p className="ui-text ui-text--muted">{ru.about.tech}</p>
        <div className="ui-actions">{back}</div>
      </Panel>
    )
  }

  if (view === 'levels') {
    return (
      <LevelSelect sets={sets} onPlay={onPlay} onNewRun={onNewRun} onBack={() => setView('main')} />
    )
  }

  return (
    <div className="ui-overlay ui-menu">
      <div className="ui-menu__brand">
        <div className="ui-menu__flag" aria-hidden>
          <span />
        </div>
        <h1 className="ui-menu__title">{ru.title}</h1>
        <p className="ui-menu__subtitle">{ru.subtitle}</p>
      </div>
      <div className="ui-menu__card">
        <button
          className="ui-btn ui-btn--primary ui-btn--big"
          onClick={() => setView('levels')}
          autoFocus
        >
          {ru.menu.play}
        </button>
        <div className="ui-menu__links">
          <button className="ui-btn ui-btn--ghost" onClick={() => setView('settings')}>
            {ru.menu.settings}
          </button>
          <button className="ui-btn ui-btn--ghost" onClick={() => setView('about')}>
            {ru.menu.about}
          </button>
        </div>
      </div>
    </div>
  )
}
