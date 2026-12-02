/**
 * Отладка: быстрый переход к любой лунке любого уровня (набора лунок), без меню и без прохождения
 * предыдущих. Предыдущие лунки набора считаются сыгранными в пар — иначе экран итога набора и
 * сохранение партии ждали бы их счёт. Завершённые после перехода лунки сохраняются как обычно.
 */
import { gameStore, levelSets } from '../stores/game'

/** Перейти к лунке levelIndex уровня setIndex. */
export function jumpToHole(setIndex: number, levelIndex: number): void {
  const set = levelSets[setIndex]
  const level = set?.levels[levelIndex]
  if (!set || !level) return
  gameStore.setState({
    setIndex,
    levelIndex,
    holeScores: set.levels.slice(0, levelIndex).map((l) => l.par),
    strokes: 0,
    paused: false,
    phase: 'loading',
  })
}

/** Соседняя лунка: delta = ±1, через границу уровней (после последней лунки — первая следующего). */
export function stepHole(delta: 1 | -1): void {
  const { setIndex, levelIndex } = gameStore.getState()
  const count = levelSets.length
  let s = setIndex
  let l = levelIndex + delta
  if (l < 0) {
    s = (s - 1 + count) % count
    l = levelSets[s]!.levels.length - 1
  } else if (l >= levelSets[s]!.levels.length) {
    s = (s + 1) % count
    l = 0
  }
  jumpToHole(s, l)
}

/** Соседний уровень (набор лунок), с его первой лунки. */
export function stepSet(delta: 1 | -1): void {
  const count = levelSets.length
  jumpToHole((gameStore.getState().setIndex + delta + count) % count, 0)
}

/** Все лунки для списка выбора: «3.2 Кочки» → [уровень, лунка]. */
export function holeOptions(): Record<string, string> {
  return Object.fromEntries(
    levelSets.flatMap((set, s) =>
      set.levels.map((level, l) => [`${s + 1}.${l + 1} ${level.name}`, `${s}:${l}`]),
    ),
  )
}
