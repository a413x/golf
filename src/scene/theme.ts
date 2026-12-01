/**
 * Оформление уровня (тема набора лунок, `LevelSetSchema.theme`): «парк» — модели Kenney как есть,
 * остальные темы — те же модели со своим атласом цветов (`colormap-<тема>.png`, делает
 * `scripts/gen-theme-colormaps.py`): город — светлый бетон и жёлтые бортики, Египет — песчаник.
 */
import { createContext, useContext } from 'react'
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

const maps = new Map<PaintedTheme, Texture>()
/** Атлас темы: грузится один раз, настройки выборки — как у атласа из GLB. */
function themeTexture(theme: PaintedTheme, like: Texture): Texture {
  let map = maps.get(theme)
  if (!map) {
    map = new TextureLoader().load(colormapUrl(theme))
    map.colorSpace = SRGBColorSpace
    map.flipY = like.flipY
    map.magFilter = like.magFilter
    map.minFilter = like.minFilter
    map.wrapS = like.wrapS
    map.wrapT = like.wrapT
    maps.set(theme, map)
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
