import { Environment } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { NeutralToneMapping, Object3D, Vector3, type DirectionalLight } from 'three'
import type { Course } from '../core/course'
import { AdaptiveQuality } from './AdaptiveQuality'
import type { LevelTheme } from '../core/level-schema'
import { CityScenery } from './sky/CityScenery'
import { EgyptScenery } from './sky/EgyptScenery'
import { skyPaletteFor, SUN_DIRECTION } from './sky/palette'
import { IslandShadow } from './sky/IslandShadow'
import { Scenery } from './sky/Scenery'
import { SkyDome } from './sky/SkyDome'

/** Локальная карта освещения (N-42: никаких CDN-пресетов drei). Poly Haven, CC0, см. CREDITS.txt. */
const HDR_URL = `${import.meta.env.BASE_URL}env/sky-512.hdr`

/** Туман: трасса (камера не дальше 12 м) чистая, холмы на горизонте тонут в дымке. */
const FOG_NEAR = 9
const FOG_FAR = 70

/** Запас теневой камеры вокруг трассы, м: тень мяча и флага у края. */
const SHADOW_MARGIN = 1
const SUN_DISTANCE = 12

type Bounds = Course['bounds']

/** Тон-маппинг Neutral: сохраняет насыщенные цвета Kenney лучше ACES. */
function useToneMapping() {
  const get = useThree((s) => s.get)
  useLayoutEffect(() => {
    const { gl } = get()
    gl.toneMapping = NeutralToneMapping
    gl.toneMappingExposure = 0.95
  }, [get])
}

/**
 * Солнце: направленный свет с тенями, теневая камера подогнана под трассу уровня,
 * чтобы разрешение карты теней тратилось только на неё.
 */
function Sun({ bounds }: { bounds: Bounds }) {
  const light = useRef<DirectionalLight>(null)
  const target = useMemo(() => new Object3D(), [])
  const { center, half, mapSize } = useMemo(() => {
    const cx = (bounds.min[0] + bounds.max[0]) / 2
    const cz = (bounds.min[2] + bounds.max[2]) / 2
    const dx = bounds.max[0] - bounds.min[0]
    const dz = bounds.max[2] - bounds.min[2]
    const h = Math.hypot(dx, dz) / 2 + SHADOW_MARGIN
    return { center: new Vector3(cx, 0, cz), half: h, mapSize: h > 4 ? 2048 : 1024 }
  }, [bounds])
  const position = useMemo(
    () => new Vector3(...SUN_DIRECTION).normalize().multiplyScalar(SUN_DISTANCE).add(center),
    [center],
  )

  useLayoutEffect(() => {
    target.position.copy(center)
    target.updateMatrixWorld()
    const l = light.current
    if (!l) return
    const cam = l.shadow.camera
    cam.left = -half
    cam.right = half
    cam.top = half
    cam.bottom = -half
    cam.near = 0.5
    cam.far = SUN_DISTANCE * 2
    cam.updateProjectionMatrix()
    if (l.shadow.mapSize.x !== mapSize) {
      l.shadow.mapSize.set(mapSize, mapSize)
      l.shadow.map?.dispose()
      l.shadow.map = null
    }
  }, [center, half, mapSize, target])

  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={light}
        position={position}
        target={target}
        color="#fff4e0"
        intensity={2}
        castShadow
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={3}
      />
    </>
  )
}

/**
 * Цвет фона и туман темы. Вне Suspense уровня: пока грузятся модели, атлас и HDR, виден цвет неба,
 * а не пустой холст.
 */
export function SceneBackground({ theme }: { theme: LevelTheme }) {
  useToneMapping()
  const palette = skyPaletteFor(theme)
  return (
    <>
      <color attach="background" args={[palette.horizon]} />
      <fog attach="fog" args={[palette.horizon, FOG_NEAR, FOG_FAR]} />
    </>
  )
}

/**
 * Свет, небо и фон сцены (architecture §9). Отдельный файл, чтобы визуал менялся
 * независимо от игровой логики.
 *
 * - освещение и отражения — локальный HDR через `Environment` (фон им не рисуем);
 * - солнце с тенями под размер трассы;
 * - небо — градиент палитры темы, туман; внизу долина с холмами (парк) или город (`city`);
 * - мягкая тень «острова» трассы на земле (`IslandShadow`, вместо `ContactShadows`);
 * - адаптивное качество по FPS.
 */
export function SceneEnvironment({ course, theme }: { course: Course; theme: LevelTheme }) {
  const { bounds } = course
  const cx = (bounds.min[0] + bounds.max[0]) / 2
  const cz = (bounds.min[2] + bounds.max[2]) / 2
  const radius = Math.hypot(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]) / 2
  const palette = skyPaletteFor(theme)

  return (
    <>
      {/* Без своего Suspense: свет HDR появляется вместе с трассой, а не после неё. */}
      <Environment files={HDR_URL} environmentIntensity={0.4} />
      <Sun bounds={bounds} />
      <SkyDome palette={palette} />
      {theme === 'city' ? (
        <CityScenery center={[cx, cz]} radius={radius} />
      ) : theme === 'egypt' ? (
        <EgyptScenery center={[cx, cz]} radius={radius} />
      ) : (
        <Scenery center={[cx, cz]} />
      )}
      <IslandShadow course={course} color={palette.shadow} lift={theme === 'city' ? 0.15 : 0} />
      <AdaptiveQuality />
    </>
  )
}
