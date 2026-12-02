/**
 * Оформление уровня (тема набора лунок, `LevelSetSchema.theme`): «парк» — модели Kenney как есть,
 * остальные темы — те же модели со своим атласом цветов (`colormap-<тема>.png`, делает
 * `scripts/gen-theme-colormaps.py`): город — светлый бетон и жёлтые бортики, Египет — песчаник.
 */
import { createContext, use, useContext } from 'react'
import {
  SRGBColorSpace,
  TextureLoader,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from 'three'
import type { LevelTheme } from '../core/level-schema'

export const ThemeContext = createContext<LevelTheme>('park')

export const useLevelTheme = () => useContext(ThemeContext)

type PaintedTheme = Exclude<LevelTheme, 'park'>

const colormapUrl = (theme: PaintedTheme) =>
  `${import.meta.env.BASE_URL}models/kenney/Textures/colormap-${theme}.png`

/** Атлас темы и обещание его загрузки: пока картинки нет, модели с ним рисовались бы чёрными. */
interface ThemeMap {
  texture: Texture
  loaded: Promise<void>
  /** Настройки выборки уже взяты у атласа из GLB. */
  configured: boolean
}

const maps = new Map<PaintedTheme, ThemeMap>()

function loadThemeMap(theme: PaintedTheme): ThemeMap {
  let entry = maps.get(theme)
  if (!entry) {
    let done!: () => void
    const loaded = new Promise<void>((resolve) => (done = resolve))
    // Ошибка загрузки не держит уровень: модели останутся без атласа темы.
    const texture = new TextureLoader().load(colormapUrl(theme), done, undefined, done)
    texture.colorSpace = SRGBColorSpace
    entry = { texture, loaded, configured: false }
    maps.set(theme, entry)
  }
  return entry
}

/**
 * Ждёт атлас темы (Suspense): уровень показывается, только когда модели можно перекрасить.
 * Вызывается в Level до отрисовки моделей.
 */
export function useThemeReady(theme: LevelTheme): void {
  if (theme !== 'park') use(loadThemeMap(theme).loaded)
}

/** Атлас темы с настройками выборки, как у атласа из GLB. */
function themeTexture(theme: PaintedTheme, like: Texture): Texture {
  const entry = loadThemeMap(theme)
  const map = entry.texture
  if (!entry.configured) {
    map.flipY = like.flipY
    map.magFilter = like.magFilter
    map.minFilter = like.minFilter
    map.wrapS = like.wrapS
    map.wrapT = like.wrapT
    map.needsUpdate = map.image !== undefined && map.image !== null
    entry.configured = true
  }
  return map
}

/** Копии материалов Kenney под тему: одна на исходный материал и тему. */
const themed = new Map<PaintedTheme, WeakMap<Material, Material>>()

function themedMaterial(theme: PaintedTheme, m: Material): Material {
  const map = (m as MeshStandardMaterial).map
  if (!map) return m
  let cache = themed.get(theme)
  if (!cache) themed.set(theme, (cache = new WeakMap()))
  let copy = cache.get(m)
  if (!copy) {
    const c = m.clone() as MeshStandardMaterial
    c.map = themeTexture(theme, map)
    copy = c
    cache.set(m, copy)
  }
  return copy
}

/**
 * Перекрашивает клон модели Kenney под тему. Для парка ничего не делает. Меняются только
 * материалы с атласом цветов; свои материалы (прозрачная мельница) клонируются после этого.
 */
export function applyTheme(object: Object3D, theme: LevelTheme): void {
  if (theme === 'park') return
  const paint = (m: Material) => themedMaterial(theme, m)
  object.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(paint) : paint(mesh.material)
  })
}
