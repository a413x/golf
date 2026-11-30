import { ru } from '../i18n/ru'
import type { MenuSet } from './types'

export interface LevelSelectProps {
  sets: readonly MenuSet[]
  /** Играть уровень: продолжить сохранённую партию или начать новую. */
  onPlay(setIndex: number): void
  /** Начать уровень заново, бросив сохранённую партию. */
  onNewRun(setIndex: number): void
  onBack(): void
}

/** Снимок лунки уровня, сделанный `npm run previews`. */
const previewUrl = (id: string) => `${import.meta.env.BASE_URL}previews/${id}.webp`

/** Экран выбора уровня: сетка карточек всех уровней. */
export function LevelSelect({ sets, onPlay, onNewRun, onBack }: LevelSelectProps) {
  // Фокус — на первом открытом, но ещё не пройденном уровне (или на первом).
  const focusIndex = Math.max(
    0,
    sets.findIndex((s) => s.unlocked && !s.completed),
  )
  return (
    <div className="ui-overlay ui-overlay--dim ui-levels">
      <header className="ui-levels__head">
        <button className="ui-btn ui-btn--small" onClick={onBack}>
          ← {ru.menu.back}
        </button>
        <h2 className="ui-levels__title">{ru.menu.chooseLevel}</h2>
      </header>
      <div className="ui-levels__grid">
        {sets.map((set, i) => (
          <LevelCard
            key={set.id}
            set={set}
            number={i + 1}
            autoFocus={i === focusIndex}
            onPlay={() => onPlay(i)}
            onNewRun={() => onNewRun(i)}
          />
        ))}
      </div>
    </div>
  )
}

interface LevelCardProps {
  set: MenuSet
  number: number
  autoFocus: boolean
  onPlay(): void
  onNewRun(): void
}

/** Карточка уровня: превью, номер, лунки и пар, рекорд, кнопки; закрытый — с подсказкой. */
function LevelCard({ set, number, autoFocus, onPlay, onNewRun }: LevelCardProps) {
  const hasSave = set.savedLevelIndex !== null
  const locked = !set.unlocked
  return (
    <section className={`ui-level${locked ? ' ui-level--locked' : ''}`} aria-disabled={locked}>
      <div className="ui-level__preview">
        <img src={previewUrl(set.id)} alt="" loading="lazy" draggable={false} />
        {locked && (
          <span className="ui-level__lock" aria-hidden>
            🔒
          </span>
        )}
        {set.completed && <span className="ui-level__done">{ru.menu.completed}</span>}
      </div>
      <div className="ui-level__body">
        <h3 className="ui-level__name">{ru.menu.level(number)}</h3>
        <p className="ui-level__meta">{ru.menu.holesPar(set.holes, set.par)}</p>
        <p className="ui-level__meta">
          {ru.menu.record}: <strong>{set.bestRun ?? '—'}</strong>
        </p>
        {locked ? (
          <p className="ui-level__locked">{ru.menu.locked(number - 1)}</p>
        ) : (
          <div className="ui-level__actions">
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
      </div>
    </section>
  )
}
