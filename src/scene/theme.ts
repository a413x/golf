/**
 * Оформление уровня (тема набора лунок, `LevelSetSchema.theme`): «парк» — модели Kenney как есть,
 * «город» — те же модели с городским атласом цветов (`colormap-city.png`, делает
 * `scripts/gen-city-colormap.py`): серые дорожки, жёлтые бортики, жёлто-серые объекты.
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

const CITY_COLORMAP = `${import.meta.env.BASE_URL}models/kenney/Textures/colormap-city.png`

let cityMap: Texture | null = null
/** Городской атлас: грузится один раз, настройки выборки — как у атласа из GLB. */
function cityTexture(like: Texture): Texture {
  if (!cityMap) {
    cityMap = new TextureLoader().load(CITY_COLORMAP)
    cityMap.colorSpace = SRGBColorSpace
    cityMap.flipY = like.flipY
    cityMap.magFilter = like.magFilter
    cityMap.minFilter = like.minFilter
    cityMap.wrapS = like.wrapS
    cityMap.wrapT = like.wrapT
  }
  return cityMap
}

/** Городские копии материалов Kenney: одна на исходный материал. */
const cityMaterials = new WeakMap<Material, Material>()

function cityMaterial(m: Material): Material {
  const map = (m as MeshStandardMaterial).map
  if (!map) return m
  let city = cityMaterials.get(m)
  if (!city) {
    const copy = m.clone() as MeshStandardMaterial
    copy.map = cityTexture(map)
    city = copy
    cityMaterials.set(m, city)
  }
  return city
}

/**
 * Перекрашивает клон модели Kenney под тему. Для парка ничего не делает. Меняются только
 * материалы с атласом цветов; свои материалы (прозрачная мельница) клонируются после этого.
 */
export function applyTheme(object: Object3D, theme: LevelTheme): void {
  if (theme === 'park') return
  object.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(cityMaterial)
      : cityMaterial(mesh.material)
  })
}
