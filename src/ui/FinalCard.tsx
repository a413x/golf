import { formatVsPar, ru } from '../i18n/ru'
import type { CourseHole } from './types'
import { Panel } from './Panel'
import { scoreTone } from './score-term'

export interface FinalCardProps {
  course: readonly CourseHole[]
  /** Удары по лункам партии, по порядку. */
  holeScores: readonly number[]
  newRecord: boolean
  bestRun: number | null
  /** Номер уровня (с 1), который открыла эта партия, или null. */
  unlockedNumber?: number | null
  /** Номер следующего открытого уровня (с 1): кнопка перехода к нему, или null. */
  nextSetNumber?: number | null
  onNextSet?(): void
  onNewRun(): void
  onMenu(): void
}

/** Итоговая карточка (F-24): удары по лункам, сумма, пар партии, отметка рекорда. */
export function FinalCard({
  course,
  holeScores,
  newRecord,
  bestRun,
  unlockedNumber = null,
  nextSetNumber = null,
  onNextSet,
  onNewRun,
  onMenu,
}: FinalCardProps) {
  const total = holeScores.reduce((a, b) => a + b, 0)
  const playedPar = course.slice(0, holeScores.length).reduce((a, h) => a + h.par, 0)
  const diff = total - playedPar
  return (
    <Panel title={ru.final.title} wide>
      {newRecord && <div className="ui-badge">{ru.final.newRecord}</div>}
      {unlockedNumber !== null && (
        <div className="ui-badge ui-badge--unlock">{ru.final.unlocked(unlockedNumber)}</div>
      )}
      <div className="ui-scorecard-wrap">
        <table className="ui-scorecard">
          <thead>
            <tr>
              <th scope="row">{ru.final.hole}</th>
              {course.map((h, i) => (
                <th key={h.id} scope="col">
                  {i + 1}
                </th>
              ))}
              <th scope="col">{ru.final.total}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="ui-scorecard__par">
              <th scope="row">{ru.final.par}</th>
              {course.map((h) => (
                <td key={h.id}>{h.par}</td>
              ))}
              <td>{playedPar}</td>
            </tr>
            <tr>
              <th scope="row">{ru.final.strokes}</th>
              {course.map((h, i) => {
                const s = holeScores[i]
                return (
                  <td
                    key={h.id}
                    className={s === undefined ? '' : `ui-tone--${scoreTone(s, h.par)}`}
                  >
                    {s ?? '—'}
                  </td>
                )
              })}
              <td className="ui-scorecard__total">{total}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="ui-final__summary">
        <span>{ru.final.vsPar}</span>
        <strong className={`ui-tone--${diff < 0 ? 'good' : diff === 0 ? 'even' : 'bad'}`}>
          {formatVsPar(diff)}
        </strong>
        {!newRecord && bestRun !== null && <em>{ru.final.best(bestRun)}</em>}
      </div>
      <div className="ui-actions">
        <button className="ui-btn ui-btn--ghost" onClick={onMenu}>
          {ru.final.menu}
        </button>
        {nextSetNumber !== null && onNextSet ? (
          <>
            <button className="ui-btn" onClick={onNewRun}>
              {ru.final.again}
            </button>
            <button className="ui-btn ui-btn--primary ui-btn--big" onClick={onNextSet}>
              {ru.final.nextSet(nextSetNumber)}
            </button>
          </>
        ) : (
          <button className="ui-btn ui-btn--primary ui-btn--big" onClick={onNewRun}>
            {ru.final.again}
          </button>
        )}
      </div>
    </Panel>
  )
}
