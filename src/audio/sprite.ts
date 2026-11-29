// Сгенерировано scripts/gen-sounds.mjs, не править руками.
/** Аудиоспрайт: имя → [начало, длительность] в миллисекундах. */
export const SPRITE = {
  shot: [0, 250],
  knockWall: [400, 220],
  knockObstacle: [770, 250],
  splash: [1170, 1000],
  cup: [2320, 600],
  fanfare: [3070, 1800],
  out: [5020, 600],
  whoosh: [5770, 600],
  teleport: [6520, 900],
} as const satisfies Record<string, readonly [number, number]>

export type SoundName = keyof typeof SPRITE
