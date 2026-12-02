import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { GameState, Phase } from '../core/types'
import { ru } from '../i18n/ru'
import { useSettings } from '../stores/settings'
import { FinalCard } from './FinalCard'
import { Hint, hintSeen, markHintSeen } from './Hint'
import { HoleResult } from './HoleResult'
import { Hud, Toast } from './Hud'
import { MainMenu } from './MainMenu'
import { PauseMenu } from './PauseMenu'
import type { CourseHole, UiRecords } from './types'
import './ui.css'

export interface GameUiProps {
  /** Состояние игры: реальный store трека B или заглушка из ui/dev. */
  game: GameState
  course: readonly CourseHole[]
  records: UiRecords
}

/** Фазы, в которых идёт игра на лунке и виден HUD. */
const PLAY_PHASES: ReadonlySet<Phase> = new Set([
  'loading',
  'aiming',
  'dragging',
  'rolling',
  'outOfBounds',
  'holed',
  'holeResult',
])

/** Пауза разрешена в игровых фазах, кроме прицеливания (F-51, architecture §4). */
function canPause(phase: Phase): boolean {
  return PLAY_PHASES.has(phase) && phase !== 'dragging' && phase !== 'holeResult'
}

/**
 * Весь интерфейс поверх canvas: выбирает экран по фазе. Кладётся в контейнер,
 * который накрывает canvas (`position: relative` у родителя).
 */
export function GameUi({ game, course, records }: GameUiProps) {
  const reduceMotion = useSettings((s) => s.reduceMotion)
  // Подсказку уже показывали в этой сессии вкладки — больше не показываем.
  const [hintDismissed, setHintDismissed] = useState(hintSeen)
  const { phase, paused, levelIndex, strokes } = game

  const showHint =
    levelIndex === 0 &&
    strokes === 0 &&
    !hintDismissed &&
    !paused &&
    (phase === 'aiming' || phase === 'dragging')

  // Показали — до конца сессии больше не покажем: на экране она остаётся до удара или «Понятно»,
  // а после этого не возвращается и при новом заходе на первую лунку (GameUi не перемонтируется).
  const hintShown = useRef(false)
  useEffect(() => {
    if (showHint) {
      hintShown.current = true
      markHintSeen()
    } else if (hintShown.current && !paused) {
      // Пауза прячет подсказку только на время паузы.
      setHintDismissed(true)
    }
  }, [showHint, paused])

  // Esc: пауза/продолжение. Фазу берём из последнего рендера, а не из store: если ввод трека A
  // в том же keydown отменил прицеливание (dragging → aiming), пауза не должна включиться.
  const latest = useRef({ phase, paused, setPaused: game.setPaused })
  useLayoutEffect(() => {
    latest.current = { phase, paused, setPaused: game.setPaused }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return
      const { phase, paused, setPaused } = latest.current
      if (paused) setPaused(false)
      else if (canPause(phase)) setPaused(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const hole = course[levelIndex]
  const holeNo = levelIndex + 1
  const rootClass = `ui-root${reduceMotion ? ' ui-reduce-motion' : ''}`

  if (phase === 'menu') {
    return (
      <div className={rootClass}>
        <MainMenu
          sets={records.sets}
          onPlay={(i) =>
            records.sets[i]?.savedLevelIndex !== null ? game.continueRun(i) : game.startRun(i)
          }
          onNewRun={game.startRun}
        />
      </div>
    )
  }

  if (phase === 'final') {
    const next = records.sets[game.setIndex + 1]
    return (
      <div className={rootClass}>
        <FinalCard
          course={course}
          holeScores={game.holeScores}
          newRecord={records.newRecord}
          bestRun={records.bestRun}
          unlockedNumber={records.unlockedSetIndex !== null ? records.unlockedSetIndex + 1 : null}
          nextSetNumber={next?.unlocked ? game.setIndex + 2 : null}
          onNextSet={() => game.startRun(game.setIndex + 1)}
          onNewRun={() => game.startRun(game.setIndex)}
          onMenu={game.toMenu}
        />
      </div>
    )
  }

  if (!hole) return null

  return (
    <div className={rootClass}>
      <Hud
        hole={holeNo}
        totalHoles={course.length}
        par={hole.par}
        strokes={strokes}
        onPause={() => game.setPaused(true)}
        onRestart={game.restartHole}
        controlsDisabled={!canPause(phase) || paused}
      />
      {phase === 'loading' && <Toast text={ru.hud.loading} />}
      {phase === 'outOfBounds' && <Toast text={ru.hud.outOfBounds} tone="warn" />}
      {phase === 'holed' && <Toast text={ru.hud.holed} tone="good" />}
      {showHint && <Hint onDismiss={() => setHintDismissed(true)} />}
      {phase === 'holeResult' && (
        <HoleResult
          hole={holeNo}
          name={hole.name}
          par={hole.par}
          strokes={strokes}
          isLast={levelIndex === course.length - 1}
          onNext={game.nextHole}
        />
      )}
      {paused && (
        <PauseMenu
          onResume={() => game.setPaused(false)}
          onRestart={() => {
            game.setPaused(false)
            game.restartHole()
          }}
          onMenu={() => {
            game.setPaused(false)
            game.toMenu()
          }}
        />
      )}
    </div>
  )
}
