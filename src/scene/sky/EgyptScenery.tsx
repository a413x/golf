/**
 * Пустыня под трассой и вокруг (тема `egypt`): песок с дюнами, пирамиды на горизонте, обелиски
 * с позолоченными верхушками и камни; облака — отдельно, белые (`Clouds`). Всё — одна склеенная геометрия с цветом
 * вершин (один draw call), как долина парка (`Scenery.tsx`).
 *
 * Рядом с трассой всё ниже её уровня (камера кружит вокруг мяча), дальше — выше; большие пирамиды
 * стоят в 40–55 м — ближе дальней границы тумана (70 м), их силуэты видны в дымке.
 */
import { useMemo } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  PlaneGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { EGYPT_PALETTE as P } from './palette'
import { Clouds, GROUND_Y, pick, piece, rng } from './Scenery'

/** Ровная площадка под трассой, м сверх её полудиагонали: там лежит тень. */
const FLAT_MARGIN = 5

/** Высота песка: под трассой ровно, дальше дюны — длинные косые волны. */
function duneY(x: number, z: number, flat: number) {
  const r = Math.hypot(x, z)
  const k = Math.min(Math.max((r - flat) / 16, 0), 1)
  const wave =
    Math.sin(x * 0.09 + z * 0.04) * 1.2 +
    Math.sin(z * 0.13 - x * 0.05 + 1) * 0.7 +
    Math.sin((x + z) * 0.21 + 2) * 0.25
  return GROUND_Y + k * (wave + 0.8)
}

/** Песок: сетка с дюнами, пятна оттенков песка по граням (low-poly). */
function buildSand(rand: () => number, flat: number) {
  const size = 190
  const grid = new PlaneGeometry(size, size, 64, 64).rotateX(-Math.PI / 2)
  const step = size / 64
  const gp = grid.getAttribute('position')
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i) + (rand() - 0.5) * step * 0.5
    const z = gp.getZ(i) + (rand() - 0.5) * step * 0.5
    gp.setXYZ(i, x, duneY(x, z, flat), z)
  }
  const geo = grid.toNonIndexed()
  grid.dispose()
  geo.deleteAttribute('uv')
  geo.computeVertexNormals()
  const pos = geo.getAttribute('position')
  const shades = [P.ground, ...P.sand].map((c) => new Color(c))
  const colors = new Float32Array(pos.count * 3)
  for (let f = 0; f < pos.count; f += 3) {
    const cx = (pos.getX(f) + pos.getX(f + 1) + pos.getX(f + 2)) / 3
    const cz = (pos.getZ(f) + pos.getZ(f + 1) + pos.getZ(f + 2)) / 3
    const n = Math.sin(cx * 0.07 + 0.3) * Math.cos(cz * 0.09) * 0.7 + (rand() - 0.5) * 0.8
    const c = shades[Math.min(shades.length - 1, Math.max(0, Math.floor((n + 1) * 2.5)))]!
    for (let k = 0; k < 3; k++) colors.set([c.r, c.g, c.b], (f + k) * 3)
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geo
}

/** Самая низкая точка песка под квадратом со стороной size вокруг (x, z). */
function lowestDune(x: number, z: number, size: number, flat: number) {
  let low = Infinity
  const h = size / 2
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++)
      low = Math.min(low, duneY(x - h + (i * size) / 4, z - h + (j * size) / 4, flat))
  return low
}

/**
 * Пирамида: четырёхгранный конус, грани вдоль осей. Основание опущено до самой низкой точки песка
 * под ним: на дюнах углы основания не висят в воздухе, лишнее уходит в песок.
 */
function pyramid(x: number, z: number, base: number, height: number, flat: number, color: string) {
  const sink = height * 0.06
  return piece(
    new ConeGeometry(base / Math.SQRT2, height + sink, 4, 1).translate(0, (height + sink) / 2, 0),
    color,
    [x, lowestDune(x, z, base, flat) - sink, z],
    [1, 1, 1],
    Math.PI / 4,
  )
}

/** Пирамиды не пересекаются: квадраты оснований с зазором не перекрываются. */
type Placed = { x: number; z: number; half: number }
const overlaps = (list: readonly Placed[], x: number, z: number, half: number) =>
  list.some((p) => Math.abs(p.x - x) < p.half + half + 3 && Math.abs(p.z - z) < p.half + half + 3)

function buildDesert(radius: number) {
  const rand = rng(20261202)
  const flat = radius + FLAT_MARGIN
  const parts: BufferGeometry[] = [buildSand(rand, flat)]

  // Большие пирамиды на горизонте: тройка, как в Гизе, и одиночные. Каждая встаёт, только если
  // не задевает уже поставленные; иначе пробуем другое место.
  const placed: Placed[] = []
  const place = (a: number, d: number, base: number, color: string) => {
    for (let tries = 0; tries < 12; tries++) {
      const x = Math.cos(a) * d
      const z = Math.sin(a) * d
      if (!overlaps(placed, x, z, base / 2)) {
        placed.push({ x, z, half: base / 2 })
        parts.push(pyramid(x, z, base, base * 0.7, flat, color))
        return
      }
      a += 0.12
    }
  }
  const giza = rand() * Math.PI * 2
  place(giza, 42, 30, P.stone[0])
  place(giza + 0.75, 48, 22, P.stone[2])
  place(giza + 1.3, 44, 14, P.stone[1])
  for (let i = 0; i < 5; i++) {
    const b = 8 + rand() * 10
    place(giza + Math.PI * (0.6 + rand() * 1.1), 38 + rand() * 16, b, pick(P.stone, rand))
  }

  // Обелиски: кольцо подальше от трассы, верх ниже уровня трассы вблизи; не на пирамидах.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + rand() * 0.3
    const d = flat + 4 + rand() * 18
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    const h = d < flat + 10 ? 3.2 + rand() * 1.5 : 5 + rand() * 4
    const w = 0.35 + h * 0.04
    // Не из пирамиды: обелиск вставал прямо в основание (плейтест).
    if (overlaps(placed, x, z, w / 2 + 1)) continue
    const y = duneY(x, z, flat)
    parts.push(
      piece(
        new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
        pick(P.stone, rand),
        [x, y, z],
        [w, h, w],
      ),
    )
    parts.push(
      piece(
        new ConeGeometry(w / Math.SQRT2, w * 0.9, 4, 1).translate(0, w * 0.45, 0),
        P.gold,
        [x, y + h, z],
        [1, 1, 1],
        Math.PI / 4,
      ),
    )
  }

  // Камни.
  for (let i = 0; i < 30; i++) {
    const a = rand() * Math.PI * 2
    const d = flat + rand() * 40
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    const r = 0.3 + rand() * 0.9
    parts.push(
      piece(
        new IcosahedronGeometry(1, 0),
        pick(P.rock, rand),
        [x, duneY(x, z, flat) + r * 0.2, z],
        [r * 1.3, r * 0.7, r],
        rand() * Math.PI,
        { amount: 0.3, rand },
      ),
    )
  }

  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return merged
}

/** Пустыня вокруг трассы. radius — полудиагональ трассы: ровная площадка под ней. */
export function EgyptScenery({
  center,
  radius,
}: {
  center: readonly [number, number]
  radius: number
}) {
  const geometry = useMemo(() => buildDesert(radius), [radius])
  return (
    <>
      <mesh geometry={geometry} position={[center[0], 0, center[1]]}>
        <meshStandardMaterial
          vertexColors
          flatShading
          roughness={1}
          metalness={0}
          envMapIntensity={0.6}
        />
      </mesh>
      <Clouds center={center} seed={20261203} />
    </>
  )
}
