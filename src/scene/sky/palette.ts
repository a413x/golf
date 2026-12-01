/**
 * Палитра неба и фона. В тон интерфейсу (`src/ui/ui.css`: `--ui-sky`, `--ui-grass`…) и моделям Kenney.
 * Фон и туман сходятся в одном цвете горизонта, чтобы холмы растворялись в дымке.
 */
export const PALETTE = {
  /** Зенит: чуть глубже `--ui-sky-deep`. */
  zenith: '#4f9fd6',
  /** Середина неба: `--ui-sky`. */
  sky: '#9fd3f0',
  /** Горизонт и туман: тёплая дымка в сторону `--ui-sand`. */
  horizon: '#e9f1e4',
  /** Под горизонтом: светлая трава в дымке. */
  below: '#cfe3c4',
  /** Солнечный ореол на небе. */
  sun: '#fff1c9',
  /** Земля далеко внизу и холмы: оттенки `--ui-grass`. */
  ground: '#5fa653',
  /** Пятна на земле: от тёмной травы к светлой. */
  meadow: ['#59a351', '#65ad58', '#6cb35c'],
  hills: ['#5cb85c', '#6cbf5f', '#4fa556', '#7ac96a'],
  /** Деревья: кроны и стволы. */
  foliage: ['#3a8a45', '#4a9c4c', '#2f7a3d'],
  trunk: '#8a5a3b',
  cloud: '#ffffff',
  /** Тень трассы на земле: `--ui-grass-dark`. */
  shadow: '#24572c',
} as const

/**
 * Палитра городского оформления (тема `city`): серо-голубое небо и дымка, асфальт внизу,
 * дома светлых тёплых и холодных оттенков, стекло окон.
 */
export const CITY_PALETTE = {
  zenith: '#5f93c4',
  sky: '#a8c8e0',
  horizon: '#dfe5ea',
  below: '#b8bfc6',
  sun: '#fff1d6',
  /** Асфальт улиц и площадь под трассой. */
  ground: '#4c5158',
  /** Тротуары и дворы кварталов. */
  pavement: ['#737a83', '#6a7179', '#7b828a'],
  /** Стены домов. */
  buildings: ['#d9d2c4', '#c4bba9', '#a9b2bc', '#8f9aa6', '#e4ded2', '#b8aa92', '#7f8a96'],
  /** Крыши и надстройки. */
  roof: '#5b6169',
  /** Стекло окон (вид днём). */
  glass: '#4d6a87',
  cloud: '#ffffff',
  shadow: '#23272d',
} as const

/**
 * Палитра «Египта» (тема `egypt`): тёплое небо и дымка пустыни, песок дюн, пирамиды из известняка,
 * пальмы оазиса.
 */
export const EGYPT_PALETTE = {
  zenith: '#3f94d6',
  sky: '#9cc9e8',
  horizon: '#f2e4c4',
  below: '#e6cf9c',
  sun: '#fff0c4',
  /** Песок: основной и пятна дюн. */
  ground: '#dcbc7f',
  sand: ['#d6b373', '#e2c68c', '#cfa968', '#e8cf98'],
  /** Пирамиды и обелиски: известняк в тени и на свету. */
  stone: ['#d9c08a', '#cdb07a', '#e3cc98'],
  /** Верхушки обелисков (позолота). */
  gold: '#d8a93a',
  /** Пальмы: стволы и листья; камни. */
  trunk: '#8a6a45',
  leaves: ['#4f8f3a', '#5c9c40', '#447f33'],
  rock: ['#b48a5a', '#a37a4c'],
  cloud: '#ffffff',
  shadow: '#7a5a30',
} as const

/** Цвета, общие для всех тем: небо, фон, тень трассы. */
export interface SkyPalette {
  zenith: string
  sky: string
  horizon: string
  below: string
  sun: string
  ground: string
  cloud: string
  shadow: string
}

export const skyPaletteFor = (theme: 'park' | 'city' | 'egypt'): SkyPalette =>
  theme === 'city' ? CITY_PALETTE : theme === 'egypt' ? EGYPT_PALETTE : PALETTE

/** Направление на солнце (не нормировано): совпадает с направленным светом и ореолом на небе. */
export const SUN_DIRECTION = [0.45, 0.8, 0.35] as const
