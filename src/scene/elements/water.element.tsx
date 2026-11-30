/**
 * Вода (F-30, architecture §6 «Элементы трасс»): бассейн под уровнем пола и сенсор.
 *
 * Вода стоит в клетках без тайлов (или под тайлами без пола), её поверхность ниже верха пола,
 * поэтому края тайлов выглядят как дорожка над водой. Рисуется вся вода уровня одним объектом
 * (WaterBody) — без швов между зонами; под тайлами с неполным полом рядом с водой — тоже вода. Мяч ловится двумя путями: сенсором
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
import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three'
import type { Vec3 } from '../../core/math'
import { getPhysicsConfig } from '../../core/physics-config'
import { TILE_SIZE } from '../../core/course'
import type { Water } from '../../core/elements/water'
import type { Cell } from '../../core/math'
import {
  ballPathHitsWater,
  WATER_SURFACE_Y,
  WATER_VISUAL_DEPTH,
  waterOuterEdges,
  waterSensor,
  waterVisualCells,
} from '../../core/water'
import { TILE_CATALOG } from '../tiles/catalog'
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

/** Высота волны в точке (x, z) мира: две косые волны, рябь без явного направления. */
function waveHeight(x: number, z: number, time: number): number {
  const t = time * WAVE_SPEED
  const k = (2 * Math.PI) / WAVE_LEN
  return (Math.sin(x * k + t) * 0.6 + Math.sin((x * 0.4 + z) * k * 0.8 - t * 1.3) * 0.4) * WAVE_AMP
}

/** Геометрия воды из набора клеток: поверхность сеткой и толща с боковыми стенками по внешнему краю. */
function buildWaterGeometry(cells: readonly Cell[]) {
  const half = TILE_SIZE / 2
  const n = SEGMENTS_PER_M * TILE_SIZE
  const step = TILE_SIZE / n

  // Поверхность: общие вершины на границах клеток, координаты и UV — мировые, поэтому сетка,
  // волны и текстура непрерывны через всю воду.
  const pos: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const ids = new Map<string, number>()
  const vertex = (x: number, z: number) => {
    const key = `${x.toFixed(4)},${z.toFixed(4)}`
    let id = ids.get(key)
    if (id === undefined) {
      id = pos.length / 3
      pos.push(x, 0, z)
      uv.push(x / RIPPLE_TILE_M, -z / RIPPLE_TILE_M)
      ids.set(key, id)
    }
    return id
  }
  for (const [cx, cz] of cells) {
    const x0 = cx * TILE_SIZE - half
    const z0 = cz * TILE_SIZE - half
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = vertex(x0 + i * step, z0 + j * step)
        const b = vertex(x0 + (i + 1) * step, z0 + j * step)
        const c = vertex(x0 + i * step, z0 + (j + 1) * step)
        const d = vertex(x0 + (i + 1) * step, z0 + (j + 1) * step)
        // Нормаль вверх.
        index.push(a, c, b, b, c, d)
      }
  }
  const surface = new BufferGeometry()
  surface.setAttribute('position', new Float32BufferAttribute(pos, 3))
  surface.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  surface.setIndex(index)
  surface.computeVertexNormals()

  // Толща: дно под каждой клеткой и стенки только там, где соседней клетки воды нет.
  const body: number[] = []
  const quad = (p: number[][]) =>
    body.push(...p[0]!, ...p[1]!, ...p[2]!, ...p[0]!, ...p[2]!, ...p[3]!)
  const bottom = -WATER_VISUAL_DEPTH
  for (const [cx, cz] of cells) {
    const x0 = cx * TILE_SIZE - half
    const x1 = x0 + TILE_SIZE
    const z0 = cz * TILE_SIZE - half
    const z1 = z0 + TILE_SIZE
    quad([
      [x0, bottom, z0],
      [x1, bottom, z0],
      [x1, bottom, z1],
      [x0, bottom, z1],
    ])
  }
  for (const { cell, side } of waterOuterEdges(cells)) {
    const x0 = cell[0] * TILE_SIZE - half
    const x1 = x0 + TILE_SIZE
    const z0 = cell[1] * TILE_SIZE - half
    const z1 = z0 + TILE_SIZE
    const [ax, az, bx, bz] =
      side === 'x+'
        ? [x1, z0, x1, z1]
        : side === 'x-'
          ? [x0, z0, x0, z1]
          : side === 'z+'
            ? [x0, z1, x1, z1]
            : [x0, z0, x1, z0]
    quad([
      [ax, 0, az],
      [bx, 0, bz],
      [bx, bottom, bz],
      [ax, bottom, az],
    ])
  }
  const volume = new BufferGeometry()
  volume.setAttribute('position', new Float32BufferAttribute(body, 3))
  volume.computeVertexNormals()
  return { surface, volume }
}

/**
 * Вся вода уровня одним объектом: поверхность с волнами и толща. Раньше каждая зона из JSON
 * рисовалась своим бассейном, и на стыках зон были видны их внутренние стенки.
 */
function WaterBody({ cells }: { cells: readonly Cell[] }) {
  const map = useMemo(() => getRippleTexture().clone(), [])
  const { surface, volume } = useMemo(() => buildWaterGeometry(cells), [cells])
  const base = useMemo(() => Float32Array.from(surface.attributes.position!.array), [surface])

  useEffect(
    () => () => {
      map.dispose()
      surface.dispose()
      volume.dispose()
    },
    [map, surface, volume],
  )

  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    map.offset.set(
      (time * RIPPLE_DRIFT) / RIPPLE_TILE_M,
      (Math.sin(time * 0.3) * 0.05) / RIPPLE_TILE_M,
    )
    const pos = surface.attributes.position!
    for (let i = 0; i < pos.count; i++)
      pos.setY(i, waveHeight(base[i * 3]!, base[i * 3 + 2]!, time))
    pos.needsUpdate = true
    surface.computeVertexNormals()
  })

  return (
    <group position-y={WATER_SURFACE_Y}>
      <mesh geometry={surface} receiveShadow>
        <meshStandardMaterial
          map={map}
          transparent
          opacity={0.85}
          roughness={0.12}
          metalness={0.1}
        />
      </mesh>
      <mesh geometry={volume} position-y={-0.002}>
        <meshStandardMaterial
          color={DEEP_COLOR}
          transparent
          opacity={0.85}
          roughness={0.6}
          depthWrite={false}
          side={DoubleSide}
        />
      </mesh>
    </group>
  )
}

function WaterZone({ element, ctx }: ElementProps<'water'>) {
  const sensor = useMemo(() => waterSensor(element), [element])
  // Воду уровня целиком рисует первая зона; остальные — только сенсоры и проверки.
  const cells = useMemo(() => {
    const waters = ctx.level.elements.filter((e): e is Water => e.kind === 'water')
    if (waters[0] !== element) return null
    const tiles = ctx.course.tiles.map((t) => ({
      cell: t.cell,
      partialFloor: !!TILE_CATALOG[t.type]?.partialFloor,
    }))
    return waterVisualCells(waters, tiles)
  }, [element, ctx.level, ctx.course])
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
      {cells && <WaterBody cells={cells} />}
    </>
  )
}

export const elementModule: ElementModule<'water'> = {
  kind: 'water',
  Component: WaterZone,
}
