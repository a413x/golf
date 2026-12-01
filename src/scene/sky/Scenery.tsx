import { useMemo } from 'react'
import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PALETTE } from './palette'

/** Земля далеко под трассой: трасса — «остров» над долиной. Ниже KILL_Y, мяч до неё не долетает. */
export const GROUND_Y = -7

/** Детерминированный ГСЧ (mulberry32): пейзаж одинаковый при каждом запуске. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const tmpPos = new Vector3()
const tmpQuat = new Quaternion()
const tmpScale = new Vector3()
const UP = new Vector3(0, 1, 0)

/**
 * Готовит кусок пейзажа к склейке: без индексов (плоские нормали, low-poly),
 * без UV, с цветом вершин и с перенесённой в вершины трансформацией.
 */
export function piece(
  geo: BufferGeometry,
  color: string,
  position: [number, number, number],
  scale: [number, number, number],
  yaw = 0,
  jitter?: { amount: number; rand: () => number },
) {
  const g = geo.index ? geo.toNonIndexed() : geo
  geo.dispose()
  g.deleteAttribute('uv')
  g.applyMatrix4(
    new Matrix4().compose(
      tmpPos.set(...position),
      tmpQuat.setFromAxisAngle(UP, yaw),
      tmpScale.set(...scale),
    ),
  )
  if (jitter) {
    // Сдвигаем совпадающие вершины одинаково, чтобы грани не разошлись.
    const pos = g.getAttribute('position')
    const offsets = new Map<string, [number, number, number]>()
    for (let i = 0; i < pos.count; i++) {
      const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`
      let o = offsets.get(key)
      if (!o) {
        const j = () => (jitter.rand() - 0.5) * jitter.amount
        o = [j(), pos.getY(i) > position[1] + 0.01 ? j() * 0.5 : 0, j()]
        offsets.set(key, o)
      }
      pos.setXYZ(i, pos.getX(i) + o[0], pos.getY(i) + o[1], pos.getZ(i) + o[2])
    }
  }
  g.computeVertexNormals()
  const c = new Color(color)
  const colors = new Float32Array(g.getAttribute('position').count * 3)
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = c.r
    colors[i + 1] = c.g
    colors[i + 2] = c.b
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return g
}

/** Радиус ровной площадки под трассой: там лежит тень «острова». */
const FLAT_RADIUS = 8

/** Высота рельефа: под трассой ровно, дальше пологие волны. */
function terrainY(x: number, z: number) {
  const r = Math.hypot(x, z)
  const amp = Math.min(Math.max((r - FLAT_RADIUS) / 14, 0), 1) * 1.4
  const wave = Math.sin(x * 0.13) + Math.sin(z * 0.17 + 1) + Math.sin((x + z) * 0.07 + 2)
  return GROUND_Y + amp * wave * 0.5
}

/** Земля: сетка с волнистым рельефом и пятнами разных оттенков травы по граням (low-poly). */
function buildTerrain(rand: () => number) {
  const size = 170
  const step = size / 56
  const grid = new PlaneGeometry(size, size, 56, 56).rotateX(-Math.PI / 2)
  // Сдвигаем узлы сетки до индексации граней: общие вершины двигаются вместе, сетка не рвётся.
  const gp = grid.getAttribute('position')
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i) + (rand() - 0.5) * step * 0.7
    const z = gp.getZ(i) + (rand() - 0.5) * step * 0.7
    gp.setXYZ(i, x, terrainY(x, z), z)
  }
  const geo = grid.toNonIndexed()
  grid.dispose()
  geo.deleteAttribute('uv')
  const pos = geo.getAttribute('position')
  geo.computeVertexNormals()
  const shades = [PALETTE.ground, ...PALETTE.meadow].map((c) => new Color(c))
  const colors = new Float32Array(pos.count * 3)
  for (let f = 0; f < pos.count; f += 3) {
    const cx = (pos.getX(f) + pos.getX(f + 1) + pos.getX(f + 2)) / 3
    const cz = (pos.getZ(f) + pos.getZ(f + 1) + pos.getZ(f + 2)) / 3
    // Крупные пятна по шуму от координат плюс немного случайности на гранях.
    const n = Math.sin(cx * 0.09 + 0.5) * Math.cos(cz * 0.11) * 0.6 + (rand() - 0.5) * 0.9
    const c = shades[Math.min(shades.length - 1, Math.max(0, Math.floor((n + 1) * 2)))]!
    for (let k = 0; k < 3; k++) colors.set([c.r, c.g, c.b], (f + k) * 3)
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geo
}

export const pick = <T,>(list: readonly T[], rand: () => number) =>
  list[Math.floor(rand() * list.length)]!

/** Вся долина одной геометрией: земля, холмы, деревья, облака — один draw call. */
function buildScenery() {
  const rand = rng(20261129)
  const parts: BufferGeometry[] = []

  parts.push(buildTerrain(rand))

  // Холмы кольцом вокруг трассы: ближние ниже, дальние выше, чтобы закрыть горизонт.
  for (let i = 0; i < 26; i++) {
    const angle = (i / 26) * Math.PI * 2 + rand() * 0.2
    const dist = 28 + rand() * 45
    const r = dist * (0.25 + rand() * 0.2)
    const h = r * (0.35 + rand() * 0.3)
    parts.push(
      piece(
        new IcosahedronGeometry(1, 1),
        pick(PALETTE.hills, rand),
        [Math.cos(angle) * dist, GROUND_Y - h * 0.2, Math.sin(angle) * dist],
        [r, h, r * (0.8 + rand() * 0.4)],
        rand() * Math.PI,
        { amount: 0.25, rand },
      ),
    )
  }

  // Деревья: конус кроны на стволе. Не ближе 9 м к центру и ниже трассы.
  for (let i = 0; i < 46; i++) {
    const angle = rand() * Math.PI * 2
    const dist = 9 + rand() * 26
    const x = Math.cos(angle) * dist
    const z = Math.sin(angle) * dist
    const s = 0.7 + rand() * 0.6
    parts.push(
      piece(
        new CylinderGeometry(0.12, 0.16, 0.7, 5),
        PALETTE.trunk,
        [x, terrainY(x, z) + 0.3 * s, z],
        [s, s, s],
      ),
    )
    parts.push(
      piece(
        new ConeGeometry(0.75, 1.8, 6),
        pick(PALETTE.foliage, rand),
        [x, terrainY(x, z) + (0.65 + 0.9) * s, z],
        [s, s, s],
        rand() * Math.PI,
      ),
    )
  }

  addClouds(parts, rand, PALETTE.cloud)

  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return merged
}

/** Облака: гроздья приплюснутых многогранников высоко в небе. */
export function addClouds(parts: BufferGeometry[], rand: () => number, color: string) {
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2 + rand()
    const dist = 35 + rand() * 30
    const cx = Math.cos(angle) * dist
    const cz = Math.sin(angle) * dist
    const cy = 6 + rand() * 8
    const puffs = 3 + Math.floor(rand() * 3)
    for (let k = 0; k < puffs; k++) {
      const r = 1.6 + rand() * 1.6
      parts.push(
        piece(
          new IcosahedronGeometry(1, 0),
          color,
          [cx + (k - puffs / 2) * 2 + rand(), cy + rand() * 0.8, cz + (rand() - 0.5) * 2],
          [r * 1.3, r * 0.7, r],
          rand() * Math.PI,
        ),
      )
    }
  }
}

/**
 * Долина под трассой в стиле low-poly: чтобы трасса не висела в пустоте.
 * Центрируется под трассой уровня. Тени не отбрасывает и не принимает: теневая камера
 * подогнана только под трассу (см. `Environment.tsx`).
 */
export function Scenery({ center }: { center: readonly [number, number] }) {
  const geometry = useMemo(() => buildScenery(), [])
  return (
    <mesh geometry={geometry} position={[center[0], 0, center[1]]}>
      <meshStandardMaterial
        vertexColors
        flatShading
        roughness={1}
        metalness={0}
        envMapIntensity={0.6}
      />
    </mesh>
  )
}

/**
 * Облака отдельным объектом: белые, без тумана (в общей геометрии пейзажа туман красил их в цвет
 * дымки — в пустыне в песочный). Высоко над трассой, тени не отбрасывают.
 */
export function Clouds({ center, seed }: { center: readonly [number, number]; seed: number }) {
  const geometry = useMemo(() => {
    const parts: BufferGeometry[] = []
    addClouds(parts, rng(seed), '#ffffff')
    const merged = mergeGeometries(parts)
    parts.forEach((p) => p.dispose())
    return merged
  }, [seed])
  return (
    <mesh geometry={geometry} position={[center[0], 0, center[1]]}>
      <meshStandardMaterial
        vertexColors
        flatShading
        roughness={1}
        metalness={0}
        fog={false}
        emissive="#ffffff"
        emissiveIntensity={0.35}
      />
    </mesh>
  )
}
