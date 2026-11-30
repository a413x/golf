import { useState } from 'react'
import { ru } from '../i18n/ru'
import { Panel } from './Panel'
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

type View = 'main' | 'settings' | 'about'

/** Стартовый экран (F-50) и «Об игре» с атрибуцией (N-41). */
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

  // Фокус — на первом открытом, но ещё не пройденном уровне (или на первом).
  const focusIndex = Math.max(
    0,
    sets.findIndex((s) => s.unlocked && !s.completed),
  )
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
        <div className="ui-sets">
          {sets.map((set, i) => (
            <SetCard
              key={set.id}
              set={set}
              number={i + 1}
              prevName={sets[i - 1]?.name}
              autoFocus={i === focusIndex}
              onPlay={() => onPlay(i)}
              onNewRun={() => onNewRun(i)}
            />
          ))}
        </div>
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

interface SetCardProps {
  set: MenuSet
  number: number
  prevName: string | undefined
  autoFocus: boolean
  onPlay(): void
  onNewRun(): void
}

/** Карточка уровня в меню: название, лунки и пар, рекорд, кнопка; закрытый — с подсказкой. */
function SetCard({ set, number, prevName, autoFocus, onPlay, onNewRun }: SetCardProps) {
  const hasSave = set.savedLevelIndex !== null
  const locked = !set.unlocked
  return (
    <section className={`ui-set${locked ? ' ui-set--locked' : ''}`} aria-disabled={locked}>
      <header className="ui-set__head">
        <span className="ui-set__number">{ru.menu.level(number)}</span>
        {set.completed && <span className="ui-set__done">{ru.menu.completed}</span>}
      </header>
      <h2 className="ui-set__name">
        {locked && (
          <span className="ui-set__lock" aria-hidden>
            🔒{' '}
          </span>
        )}
        {set.name}
      </h2>
      {set.description && <p className="ui-set__desc">{set.description}</p>}
      <p className="ui-set__meta">
        {ru.menu.holesPar(set.holes, set.par)}
        {set.bestRun !== null && (
          <>
            {' · '}
            {ru.menu.best.toLowerCase()} <strong>{set.bestRun}</strong>
          </>
        )}
      </p>
      {locked ? (
        <p className="ui-set__locked">{ru.menu.locked(prevName ?? '')}</p>
      ) : (
        <div className="ui-set__actions">
          <button className="ui-btn ui-btn--primary" onClick={onPlay} autoFocus={autoFocus}>
            {hasSave ? ru.menu.continue : ru.menu.play}
            {hasSave && <small>{ru.menu.continueHole(set.savedLevelIndex! + 1)}</small>}
          </button>
          {hasSave && (
            <button className="ui-btn ui-btn--small" onClick={onNewRun}>
              {ru.menu.restart}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
