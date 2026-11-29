/** Пресеты частиц (F-71). Форма определяет, каким InstancedMesh частицы рисуются. */
import type { ParticlePreset } from './particle-pool'

export type ParticleShape = 'drop' | 'flake' | 'spark'

export interface ShapedPreset extends ParticlePreset {
  shape: ParticleShape
}

/** Брызги при попадании в воду. */
export const SPLASH: ShapedPreset = {
  shape: 'drop',
  count: 46,
  spread: 0.12,
  up: [2.2, 4.2],
  radial: [0.4, 1.6],
  gravity: -9.8,
  drag: 0.4,
  life: [0.55, 0.95],
  size: [0.035, 0.075],
  spin: [0, 0],
  colors: [0xffffff, 0xdff4ff, 0xa8dcff, 0x7cc6f2],
}

/** Конфетти при попадании в лунку. */
export const CONFETTI: ShapedPreset = {
  shape: 'flake',
  count: 140,
  spread: 0.08,
  up: [3.2, 5.8],
  radial: [0.6, 2.4],
  gravity: -5.5,
  drag: 1.6,
  life: [1.6, 2.6],
  size: [0.07, 0.11],
  spin: [4, 12],
  colors: [0xff4d6d, 0xffc43d, 0x1b9aaa, 0x7ae582, 0x9b5de5, 0xffffff],
  floor: 0,
}

/** Вспышка на входе и выходе телепорта. */
export const SPARKLE: ShapedPreset = {
  shape: 'spark',
  count: 36,
  spread: 0.15,
  up: [-0.5, 2.5],
  radial: [0.8, 2.6],
  gravity: 0,
  drag: 3.5,
  life: [0.35, 0.7],
  size: [0.03, 0.06],
  spin: [0, 0],
  colors: [0x9bf6ff, 0xbdb2ff, 0xffffff, 0xa0c4ff],
}
