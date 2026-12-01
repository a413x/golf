/**
 * Бустер (F-32, architecture §6 «Элементы трасс»): полоса со стрелками на полу клетки и зона-сенсор.
 *
 * Пока мяч касается зоны и катится, перед каждым шагом физики скорость вдоль направления бустера
 * доводится до targetSpeed (core/booster.ts), поэтому на выходе она одна и та же, сколько бы
 * шагов мяч ни пробыл в зоне. При въезде — событие `booster` в шину («вжух» и вспышка полосы).
 *
 * Сенсор проверяется геометрией каждым шагом (inBoosterZone — то же пересечение шара с боксом,
 * что у сенсора Rapier), а не событиями сенсора: @react-three/rapier разбирает события раз в кадр,
 * после всех шагов кадра, и при низком FPS мяч разгонялся бы лишние шаги уже за зоной.
 */
import { useFrame } from '@react-three/fiber'
import { useBeforePhysicsStep } from '@react-three/rapier'
import { useEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending,
  CanvasTexture,
  MeshBasicMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three'
import {
  boosterDirection,
  boosterZone,
  BOOSTER_KICK,
  boostVelocity,
  BOOSTER_WIDTH,
  inBoosterZone,
} from '../../core/booster'
import { degToRad, TILE_SIZE } from '../../core/course'
import { getPhysicsConfig } from '../../core/physics-config'
import { events } from '../../events'
import { gameStore } from '../../stores/game'
import type { ElementModule, ElementProps } from './types'

/** Палитра бустера: тёмная полоса, тёплые стрелки, светящиеся края. */
const BASE_COLOR = '#2d2a4a'
const ARROW_COLORS = ['#ffd23f', '#ff9f1c', '#ff5d3a'] as const
const EDGE_COLOR = '#ffb347'
/** Стрелок на один повтор текстуры и повторов на клетку. */
const ARROWS_PER_TILE = 3
/**
 * Скорость бега стрелок, повторов текстуры в секунду. Стрелки бегут всегда: «уменьшить движение»
 * по F-75 отключает только тряску камеры.
 */
const SCROLL_SPEED = 1.6
/** Над полом: без z-fighting с моделью Kenney. */
const LIFT = 0.003
/** Яркость вспышки при въезде и её затухание, 1/с. */
const FLASH_DECAY = 3

/**
 * Текстура стрелок: шевроны, направленные к низу картинки (v = 0). На плоскости, положенной
 * на пол, низ картинки смотрит в +z группы: туда и разгоняет бустер.
 */
let arrowTexture: Texture | null = null
function getArrowTexture(): Texture {
  if (arrowTexture) return arrowTexture
  const w = 128
  const h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')!
  g.fillStyle = BASE_COLOR
  g.fillRect(0, 0, w, h)
  // Один шеврон на повтор; цвет меняется по повторам через смещение — здесь общий градиент.
  const grad = g.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, ARROW_COLORS[0])
  grad.addColorStop(0.5, ARROW_COLORS[1])
  grad.addColorStop(1, ARROW_COLORS[2])
  g.fillStyle = grad
  const tip = h * 0.78
  const thick = h * 0.3
  const margin = w * 0.14
  g.beginPath()
  g.moveTo(margin, tip - h * 0.42)
  g.lineTo(w / 2, tip)
  g.lineTo(w - margin, tip - h * 0.42)
  g.lineTo(w - margin, tip - h * 0.42 - thick)
  g.lineTo(w / 2, tip - thick)
  g.lineTo(margin, tip - h * 0.42 - thick)
  g.closePath()
  g.fill()
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  arrowTexture = texture
  return texture
}

function BoosterPad({ element, ctx }: ElementProps<'booster'>) {
  const zone = useMemo(() => boosterZone(element, ctx.course.tiles), [element, ctx.course])
  const dir = useMemo(() => boosterDirection(element.dir), [element.dir])
  const floor = zone.position[1] - zone.size[1] / 2
  const inside = useRef(false)
  const flash = useRef(0)
  /** Общий материал обоих краёв: вспышка меняет его прозрачность. */
  const glow = useMemo(
    () =>
      new MeshBasicMaterial({
        color: EDGE_COLOR,
        transparent: true,
        opacity: 0.35,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    [],
  )
  useEffect(() => () => glow.dispose(), [glow])

  const map = useMemo(() => {
    const t = getArrowTexture().clone()
    t.repeat.set(1, ARROWS_PER_TILE)
    t.needsUpdate = true
    return t
  }, [])
  useEffect(() => () => map.dispose(), [map])

  useBeforePhysicsStep(() => {
    const body = ctx.ball.body.current
    if (!body) return
    const radius = getPhysicsConfig().ball.radius
    const p = body.translation()
    const was = inside.current
    inside.current = inBoosterZone(zone, [p.x, p.y, p.z], radius)
    if (!inside.current || gameStore.getState().phase !== 'rolling') return
    if (!was) {
      flash.current = 1
      events.emit('booster', {})
    }
    // На шаге въезда — разовый толчок: быстрый мяч тоже ускоряется.
    const kick = was ? 0 : BOOSTER_KICK
    const r = boostVelocity(body.linvel(), body.angvel(), dir, element.targetSpeed, radius, kick)
    if (!r.boosted) return
    body.setLinvel(r.linvel, true)
    body.setAngvel(r.angvel, true)
  })

  useFrame((_, delta) => {
    map.offset.y = (map.offset.y + SCROLL_SPEED * delta) % 1
    flash.current = Math.max(0, flash.current - FLASH_DECAY * delta)
    glow.opacity = 0.35 + 0.65 * flash.current
  })

  return (
    <group
      position={[zone.position[0], floor + LIFT, zone.position[2]]}
      rotation-y={degToRad(element.dir)}
    >
      {/* Полоса со стрелками: картинка вниз → +z группы → направление бустера. */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[BOOSTER_WIDTH * 0.92, TILE_SIZE * 0.96]} />
        <meshStandardMaterial
          map={map}
          roughness={0.45}
          emissive={EDGE_COLOR}
          emissiveIntensity={0.12}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      {/* Светящиеся края полосы: вспыхивают при въезде мяча. */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[(side * BOOSTER_WIDTH * 0.92) / 2, 0.001, 0]}
          rotation-x={-Math.PI / 2}
          material={glow}
        >
          <planeGeometry args={[0.035, TILE_SIZE * 0.96]} />
        </mesh>
      ))}
    </group>
  )
}

export const elementModule: ElementModule<'booster'> = {
  kind: 'booster',
  Component: BoosterPad,
}
