import { useMemo } from 'react'
import { saveStorage } from '../core/save'
import { levels, useGame, useRecords } from '../stores/game'
import { GameUi } from './GameUi'
import type { CourseHole, UiRecords } from './types'

/** GameUi на реальном store партии (трек B) и рекордах из сохранения. */
export function GameUiConnected() {
  const game = useGame((s) => s)
  const hasSavedRun = useRecords((s) => s.hasSavedRun)
  const bestRun = useRecords((s) => s.bestRun)
  const lastRun = useRecords((s) => s.lastRun)

  const course: readonly CourseHole[] = useMemo(
    () => levels.map((l) => ({ id: l.id, name: l.name, par: l.par })),
    [],
  )
  const records: UiRecords = useMemo(() => {
    const run = hasSavedRun ? saveStorage.read().run : null
    return {
      bestRun,
      savedRun: run ? { levelIndex: run.levelIndex } : null,
      newRecord: lastRun?.isNewBest ?? false,
    }
  }, [hasSavedRun, bestRun, lastRun])

  return <GameUi game={game} course={course} records={records} />
}
