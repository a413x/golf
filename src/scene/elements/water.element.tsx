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
import { BufferGeometry, DoubleSide, Float32BufferAttribute, MeshStandardMaterial } from 'three'
import type { Vec3 } from '../../core/math'
import { getPhysicsConfig } from '../../core/physics-config'
import { parseTileType, TILE_SIZE } from '../../core/course'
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

/**
 * Вода — «бассейн с каустикой» (плейтест: выбор стиля): светлая лазурь, по которой бегут
 * световые сетки, как на дне бассейна. Цвет толщи — стенки бассейна.
 */
const POOL_COLOR = '#78d7e4'
const POOL_WALL_COLOR = '#3fb3c9'
/** Масштаб узора каустики: условных единиц узора на метр. Ячейка сетки ~ 15–25 см. */
const CAUSTIC_SCALE = 18
/** Насколько сетка каустики осветляет воду и светится сама (доля белого). */
const CAUSTIC_MIX = 0.7
const CAUSTIC_GLOW = 0.3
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
 * Материал поверхности: стандартный (свет и тени сцены как у остального), в шейдер встроена
 * каустика — сумма четырёх косых синусоид по мировым x и z; светлые линии там, где сумма около
 * нуля. Два слоя с разными масштабом и скоростью, чтобы узор не выглядел решёткой.
 * Время — uniform uTime, его двигает useFrame.
 */
function createPoolMaterial() {
  const uniforms = { uTime: { value: 0 } }
  const material = new MeshStandardMaterial({
    color: POOL_COLOR,
    transparent: true,
    opacity: 0.9,
    roughness: 0.15,
    metalness: 0,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPoolXZ;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPoolXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vPoolXZ;
uniform float uTime;
float causticLayer(vec2 p, float t) {
  float a = sin(p.x * 0.35 + t * 1.3) + sin(p.y * 0.42 - t * 1.1)
    + sin((p.x + p.y) * 0.25 + t * 0.8) + sin((p.x - p.y) * 0.3 - t * 1.5);
  return pow(1.0 - min(1.0, abs(a) / 1.1), 3.0);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec2 poolP = vPoolXZ * ${CAUSTIC_SCALE.toFixed(1)};
float caustic = max(
  causticLayer(poolP, uTime),
  0.6 * causticLayer(poolP * 1.37 + vec2(11.0, 5.0), uTime * 0.8)
);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), caustic * ${CAUSTIC_MIX.toFixed(2)});`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.85, 1.0, 1.0) * caustic * ${CAUSTIC_GLOW.toFixed(2)};`,
      )
  }
  material.customProgramCacheKey = () => 'pool-caustics'
  return { material, uniforms }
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

  // Поверхность: общие вершины на границах клеток, координаты мировые, поэтому сетка, волны
  // и каустика непрерывны через всю воду.
  const pos: number[] = []
  const index: number[] = []
  const ids = new Map<string, number>()
  const vertex = (x: number, z: number) => {
    const key = `${x.toFixed(4)},${z.toFixed(4)}`
    let id = ids.get(key)
    if (id === undefined) {
      id = pos.length / 3
      pos.push(x, 0, z)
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
  const pool = useMemo(() => createPoolMaterial(), [])
  const { surface, volume } = useMemo(() => buildWaterGeometry(cells), [cells])
  const base = useMemo(() => Float32Array.from(surface.attributes.position!.array), [surface])

  useEffect(
    () => () => {
      pool.material.dispose()
      surface.dispose()
      volume.dispose()
    },
    [pool, surface, volume],
  )

  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    pool.uniforms.uTime.value = time
    const pos = surface.attributes.position!
    for (let i = 0; i < pos.count; i++)
      pos.setY(i, waveHeight(base[i * 3]!, base[i * 3 + 2]!, time))
    pos.needsUpdate = true
    surface.computeVertexNormals()
  })

  return (
    <group position-y={WATER_SURFACE_Y}>
      <mesh geometry={surface} material={pool.material} receiveShadow />
      <mesh geometry={volume} position-y={-0.002}>
        <meshStandardMaterial
          color={POOL_WALL_COLOR}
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
      partialFloor: !!TILE_CATALOG[parseTileType(t.type).base]?.partialFloor,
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
