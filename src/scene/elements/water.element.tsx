/**
 * Вода (F-30, architecture §6 «Элементы трасс»): бассейн под уровнем пола и сенсор.
 *
 * Вода стоит в клетках без тайлов (или под тайлами без пола), её поверхность ниже верха пола,
 * поэтому края тайлов выглядят как дорожка над водой. Мяч ловится двумя путями: сенсором
 * от поверхности до глубины ниже аута и проверкой пути мяча каждым шагом физики (core/water.ts).
 * Что бы ни сработало первым, сцена получает ballLost('water') один раз: остальное отсекает фаза.
 */
import { useFrame } from '@react-three/fiber'
import {
  CuboidCollider,
  RigidBody,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
} from '@react-three/rapier'
import { useEffect, useMemo, useRef } from 'react'
import { CanvasTexture, PlaneGeometry, RepeatWrapping, SRGBColorSpace, type Texture } from 'three'
import type { Vec3 } from '../../core/math'
import { getPhysicsConfig } from '../../core/physics-config'
import {
  ballPathHitsWater,
  WATER_SURFACE_Y,
  WATER_VISUAL_DEPTH,
  waterBounds,
  waterSensor,
} from '../../core/water'
import { gameStore } from '../../stores/game'
import type { ElementModule, ElementProps } from './types'

/** Палитра воды: поверхность, блики ряби и толща. */
const SURFACE_COLOR = '#2f9fc4'
const RIPPLE_COLOR = 'rgba(220, 250, 255, 0.55)'
const DEEP_COLOR = '#0f4a63'
/** Размер одного повтора текстуры ряби, м, и скорость её дрейфа, м/с. */
const RIPPLE_TILE_M = 1.25
const RIPPLE_DRIFT = 0.04
/** Волны: амплитуда, м; длина, м; скорость, рад/с. */
const WAVE_AMP = 0.006
const WAVE_LEN = 0.6
const WAVE_SPEED = 1.4
/** Сетка поверхности: вершин на метр. */
const SEGMENTS_PER_M = 6
/** Утонувший мяч медленно опускается с этой скоростью, м/с. */
const SINK_SPEED = 0.12
/** Доля скорости, которая за шаг подтягивается к скорости погружения. */
const SINK_BLEND = 0.2

/**
 * Текстура ряби рисуется на canvas при загрузке: светлые волнистые линии на цвете воды.
 * Линии бесшовные по обеим осям, поэтому текстура повторяется. Одна на все зоны воды.
 */
let rippleTexture: Texture | null = null
function getRippleTexture(): Texture {
  if (rippleTexture) return rippleTexture
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  g.fillStyle = SURFACE_COLOR
  g.fillRect(0, 0, size, size)
  g.strokeStyle = RIPPLE_COLOR
  g.lineCap = 'round'
  // Детерминированный «случайный» узор: уровень должен выглядеть одинаково при каждом запуске.
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 18; i++) {
    const y0 = rnd() * size
    const amp = 3 + rnd() * 6
    const periods = 1 + Math.floor(rnd() * 3)
    const phase = rnd() * Math.PI * 2
    const x0 = rnd() * size
    const len = size * (0.15 + rnd() * 0.3)
    g.lineWidth = 1.5 + rnd() * 2
    // Отрезок синусоиды; копии со сдвигом на ±size делают узор бесшовным.
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        g.beginPath()
        for (let x = x0; x <= x0 + len; x += 4) {
          const y = y0 + Math.sin((x / size) * Math.PI * 2 * periods + phase) * amp
          if (x === x0) g.moveTo(x + dx, y + dy)
          else g.lineTo(x + dx, y + dy)
        }
        g.stroke()
      }
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  rippleTexture = texture
  return texture
}

function Waves({ width, depth }: { width: number; depth: number }) {
  const map = useMemo(() => {
    const t = getRippleTexture().clone()
    t.repeat.set(width / RIPPLE_TILE_M, depth / RIPPLE_TILE_M)
    t.needsUpdate = true
    return t
  }, [width, depth])
  const geometry = useMemo(() => {
    const sx = Math.max(1, Math.round(width * SEGMENTS_PER_M))
    const sz = Math.max(1, Math.round(depth * SEGMENTS_PER_M))
    return new PlaneGeometry(width, depth, sx, sz)
  }, [width, depth])

  useEffect(
    () => () => {
      map.dispose()
      geometry.dispose()
    },
    [map, geometry],
  )

  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    map.offset.set(
      (time * RIPPLE_DRIFT) / RIPPLE_TILE_M,
      (Math.sin(time * 0.3) * 0.05) / RIPPLE_TILE_M,
    )
    const pos = geometry.attributes.position!
    const t = clock.elapsedTime * WAVE_SPEED
    const k = (2 * Math.PI) / WAVE_LEN
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      // Две косые волны: рябь без явного направления.
      const h = Math.sin(x * k + t) * 0.6 + Math.sin((x * 0.4 - y) * k * 0.8 - t * 1.3) * 0.4
      pos.setZ(i, h * WAVE_AMP)
    }
    pos.needsUpdate = true
    geometry.computeVertexNormals()
  })

  return (
    <mesh geometry={geometry} rotation-x={-Math.PI / 2} receiveShadow>
      <meshStandardMaterial map={map} transparent opacity={0.85} roughness={0.12} metalness={0.1} />
    </mesh>
  )
}

function WaterZone({ element, ctx }: ElementProps<'water'>) {
  const sensor = useMemo(() => waterSensor(element), [element])
  const bounds = useMemo(() => waterBounds(element), [element])
  const width = bounds.maxX - bounds.minX
  const depth = bounds.maxZ - bounds.minZ
  const center: Vec3 = [(bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2]
  /** Мяч утонул именно в этой воде: пока идёт аут, он медленно погружается. */
  const sunk = useRef(false)
  const prev = useRef<Vec3 | null>(null)

  const lose = () => {
    const body = ctx.ball.body.current
    if (!body || gameStore.getState().phase !== 'rolling') return
    const p = body.translation()
    sunk.current = true
    ctx.ballLost('water', [p.x, WATER_SURFACE_Y, p.z])
  }

  useBeforePhysicsStep((world) => {
    const body = ctx.ball.body.current
    if (!body) return
    const phase = gameStore.getState().phase
    if (phase !== 'outOfBounds') sunk.current = false
    if (phase === 'rolling') {
      const p = body.translation()
      prev.current = [p.x, p.y, p.z]
      return
    }
    prev.current = null
    if (!sunk.current) return
    // Погружение: скорость тянется к медленному спуску, гравитация на этом шаге гасится.
    const v = body.linvel()
    const g = getPhysicsConfig().world.gravity * world.timestep
    const blend = (a: number, b: number) => a + (b - a) * SINK_BLEND
    body.setLinvel({ x: blend(v.x, 0), y: blend(v.y, -SINK_SPEED) + g, z: blend(v.z, 0) }, true)
    const w = body.angvel()
    body.setAngvel({ x: w.x * 0.8, y: w.y * 0.8, z: w.z * 0.8 }, true)
  })

  useAfterPhysicsStep(() => {
    const body = ctx.ball.body.current
    const from = prev.current
    if (!body || !from || gameStore.getState().phase !== 'rolling') return
    const p = body.translation()
    if (ballPathHitsWater(element, from, [p.x, p.y, p.z], getPhysicsConfig().ball.radius)) lose()
  })

  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider
          sensor
          args={[sensor.size[0] / 2, sensor.size[1] / 2, sensor.size[2] / 2]}
          position={[...sensor.position]}
          onIntersectionEnter={({ other }) => {
            if (other.rigidBody === ctx.ball.body.current) lose()
          }}
        />
      </RigidBody>
      <group position={[center[0], WATER_SURFACE_Y, center[2]]}>
        <Waves width={width} depth={depth} />
        {/* Толща воды: стенки и дно бассейна видны сквозь поверхность и сбоку. */}
        <mesh position={[0, -WATER_VISUAL_DEPTH / 2 - 0.002, 0]}>
          <boxGeometry args={[width - 0.002, WATER_VISUAL_DEPTH, depth - 0.002]} />
          <meshStandardMaterial
            color={DEEP_COLOR}
            transparent
            opacity={0.85}
            roughness={0.6}
            depthWrite={false}
          />
        </mesh>
      </group>
    </>
  )
}

export const elementModule: ElementModule<'water'> = {
  kind: 'water',
  Component: WaterZone,
}
