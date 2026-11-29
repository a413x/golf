import { ru } from '../i18n/ru'
import { Panel } from './Panel'
import { scoreLabel, scoreTone } from './score-term'

export interface HoleResultProps {
  /** Номер лунки с 1. */
  hole: number
  name: string
  par: number
  strokes: number
  isLast: boolean
  onNext(): void
}

/** Результат лунки (F-23): удары, термин относительно пара, «Дальше». */
export function HoleResult({ hole, name, par, strokes, isLast, onNext }: HoleResultProps) {
  const tone = scoreTone(strokes, par)
  return (
    <Panel title={ru.result.title(hole)} dim={false}>
      <p className="ui-result__name">{name}</p>
      <div className={`ui-result__term ui-tone--${tone}`}>{scoreLabel(strokes, par)}</div>
      <div className="ui-result__line">
        <strong>{ru.result.strokes(strokes)}</strong>
        <span>{ru.result.par(par)}</span>
      </div>
      <div className="ui-actions">
        <button className="ui-btn ui-btn--primary ui-btn--big" onClick={onNext}>
          {isLast ? ru.result.toFinal : ru.result.next}
        </button>
      </div>
    </Panel>
  )
}
