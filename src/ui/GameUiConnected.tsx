import { useMemo } from 'react'
import { levelSets, useGame, useRecords } from '../stores/game'
import { GameUi } from './GameUi'
import type { CourseHole, UiRecords } from './types'

/** GameUi на реальном store партии и рекордах из сохранения. */
export function GameUiConnected() {
  const game = useGame((s) => s)
  const sets = useRecords((s) => s.sets)
  const lastRun = useRecords((s) => s.lastRun)

  const course: readonly CourseHole[] = useMemo(
    () =>
      (levelSets[game.setIndex]?.levels ?? []).map((l) => ({ id: l.id, name: l.name, par: l.par })),
    [game.setIndex],
  )
  const records: UiRecords = useMemo(
    () => ({
      sets,
      bestRun: sets[game.setIndex]?.bestRun ?? null,
      newRecord: lastRun?.isNewBest ?? false,
      unlockedSetIndex: lastRun?.unlockedSetIndex ?? null,
    }),
    [sets, lastRun, game.setIndex],
  )

  return <GameUi game={game} course={course} records={records} />
}
