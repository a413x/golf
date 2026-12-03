/**
 * Город под трассой и вокруг неё (тема `city`): асфальт и кварталы с тротуарами — своей геометрией
 * (один draw call), дома и небоскрёбы — модели Kenney City Kit Commercial (`public/models/kenney-city/`,
 * CC0), по одной InstancedMesh на модель.
 *
 * Ближние к трассе дома ниже её уровня (камера кружит вокруг мяча и не должна упираться в стены),
 * дальше — выше, на горизонте небоскрёбы; в самом дальнем кольце — упрощённые дома (low-detail).
 * Модели грузятся только на городских уровнях; пока грузятся, видны асфальт и кварталы.
 */
import { useGLTF } from '@react-three/drei'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type InstancedMesh,
  type Material,
  type Mesh,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CITY_PALETTE as P } from './palette'
import { GROUND_Y, pick, piece, rng } from './Scenery'

/** Шаг сетки кварталов, м: квартал и улица. */
const BLOCK = 9
const STREET = 3
/** Город до этого расстояния от центра трассы, м. */
const CITY_RADIUS = 95
/**
 * Зона под трассой и вокруг неё, м сверх её полудиагонали: кварталы и улицы есть, но дома маленькие
 * (до PLAZA_HOUSE_H), далеко внизу — место под трассой не пустует, а камере ничего не мешает.
 */
const PLAZA_MARGIN = 6
const PLAZA_HOUSE_H = 3
/** Разметка улиц: пунктир по оси, четыре штриха на отрезок вдоль квартала (9 м), м. */
const DASH = { length: 1.2, step: 2.4, count: 4, width: 0.16 }
/** Ближняя зона (от края трассы, м): дома заметно ниже уровня трассы. */
const NEAR_ZONE = 14
/** Дальше этого расстояния — упрощённые дома (low-detail). */
const LOW_DETAIL_FROM = 62
/** Высота тротуара квартала, м. */
const CURB = 0.15
/**
 * Масштаб всех детальных домов City Kit (кроме небоскрёбов): этажи и окна у всех одного размера (дома
 * игрушечные, как трасса). Раньше каждый дом масштабировался под высоту участка — маленькие дома
 * под трассой рядом с большими выглядели кукольными (плейтест). Теперь на участок ставится модель,
 * которая в него помещается.
 */
const HOUSE_SCALE = 2.4
/**
 * Масштаб небоскрёбов: свой (стеклянные башни, другой стиль окон), они стоят только в дальней зоне —
 * большие дома там заменены небоскрёбами, и горизонт не проседает.
 */
const TOWER_SCALE = 4
/** Доля одиночных (целых) кварталов в зоне небоскрёбов: там на целом квартале — небоскрёб. */
const TALL_SINGLE = 0.65

const base = `${import.meta.env.BASE_URL}models/kenney-city/`

/** Модели City Kit: размеры основания и высота в единицах модели (сняты с GLB). */
const MODELS = {
  near: [
    { name: 'building-a', w: 0.88, d: 0.94, h: 1.29 },
    { name: 'building-b', w: 0.98, d: 0.94, h: 1.29 },
    { name: 'building-c', w: 0.88, d: 1.1, h: 0.89 },
    { name: 'building-d', w: 0.84, d: 0.9, h: 1.29 },
    { name: 'building-h', w: 0.88, d: 1.0, h: 1.29 },
  ],
  mid: [
    { name: 'building-f', w: 0.84, d: 1.03, h: 1.69 },
    { name: 'building-g', w: 0.98, d: 0.92, h: 1.69 },
    { name: 'building-k', w: 2.08, d: 0.94, h: 1.47 },
    { name: 'building-l', w: 1.38, d: 1.4, h: 2.27 },
    { name: 'building-m', w: 1.24, d: 1.24, h: 3.15 },
  ],
  tall: [
    { name: 'building-skyscraper-a', w: 1.36, d: 1.36, h: 2.88 },
    { name: 'building-skyscraper-b', w: 1.36, d: 1.36, h: 4.48 },
    { name: 'building-skyscraper-c', w: 1.28, d: 1.38, h: 4.08 },
    { name: 'building-skyscraper-d', w: 1.28, d: 1.38, h: 5.47 },
    { name: 'building-skyscraper-e', w: 1.3, d: 1.24, h: 4.08 },
  ],
  far: [
    { name: 'low-detail-building-a', w: 0.5, d: 0.5, h: 2.0 },
    { name: 'low-detail-building-b', w: 0.5, d: 0.5, h: 2.23 },
    { name: 'low-detail-building-c', w: 0.5, d: 0.5, h: 2.25 },
    { name: 'low-detail-building-d', w: 0.5, d: 0.5, h: 1.75 },
    { name: 'low-detail-building-g', w: 0.5, d: 0.5, h: 2.0 },
    { name: 'low-detail-building-h', w: 0.5, d: 0.5, h: 2.1 },
    { name: 'low-detail-building-l', w: 0.5, d: 0.5, h: 1.85 },
    { name: 'low-detail-building-m', w: 0.5, d: 0.5, h: 1.98 },
  ],
} as const

type CityModel = (typeof MODELS)[keyof typeof MODELS][number]

const box = () => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)

/** Асфальт и тротуары кварталов; дома — по участкам, высота по удалению от трассы. */
function layoutCity(radius: number) {
  const rand = rng(20261201)
  const parts: BufferGeometry[] = []
  const lots: { x: number; z: number; size: number; maxH: number; dist: number }[] = []

  parts.push(
    piece(
      new PlaneGeometry(CITY_RADIUS * 2.2, CITY_RADIUS * 2.2).rotateX(-Math.PI / 2),
      P.ground,
      [0, GROUND_Y, 0],
      [1, 1, 1],
    ),
  )

  const plaza = radius + PLAZA_MARGIN
  const n = Math.ceil(CITY_RADIUS / (BLOCK + STREET))
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const cx = i * (BLOCK + STREET)
      const cz = j * (BLOCK + STREET)
      const dist = Math.hypot(cx, cz)
      if (dist > CITY_RADIUS) continue
      const underCourse = Math.max(Math.abs(cx), Math.abs(cz)) - BLOCK / 2 < plaza
      parts.push(piece(box(), pick(P.pavement, rand), [cx, GROUND_Y, cz], [BLOCK, CURB, BLOCK]))
      const edge = dist - radius
      const maxH = underCourse
        ? PLAZA_HOUSE_H
        : edge < NEAR_ZONE
          ? -GROUND_Y - 2.5
          : Math.min(44, 7 + (edge - NEAR_ZONE) * 0.95)
      // Под трассой — всегда четыре маленьких дома в квартале, одиночных нет; в зоне небоскрёбов
      // чаще целые кварталы: небоскрёб шире четверти квартала.
      const tallZone = !underCourse && maxH > 16
      const four = underCourse || rand() < (tallZone ? 1 - TALL_SINGLE : 0.7)
      const size = four ? BLOCK / 2 - 0.6 : BLOCK - 1.2
      for (let k = 0; k < (four ? 4 : 1); k++) {
        const ox = four ? (k % 2 ? 1 : -1) * (BLOCK / 4) : 0
        const oz = four ? (k < 2 ? 1 : -1) * (BLOCK / 4) : 0
        lots.push({ x: cx + ox, z: cz + oz, size, maxH, dist })
      }
    }

  // Пунктир по оси улиц: на каждом отрезке вдоль квартала одинаковые штрихи с одинаковым шагом,
  // перекрёстки (между отрезками) без разметки.
  const step = BLOCK + STREET
  for (let i = -n - 1; i <= n; i++) {
    const axis = i * step + step / 2
    for (let j = -n; j <= n; j++)
      for (let k = 0; k < DASH.count; k++) {
        const mid = j * step + (k - (DASH.count - 1) / 2) * DASH.step
        if (Math.hypot(axis, mid) > CITY_RADIUS) continue
        parts.push(
          piece(box(), P.marking, [axis, GROUND_Y, mid], [DASH.width, 0.02, DASH.length]),
          piece(box(), P.marking, [mid, GROUND_Y, axis], [DASH.length, 0.02, DASH.width]),
        )
      }
  }

  const ground = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())

  // Дом на участок. Детальные дома — в одном масштабе (HOUSE_SCALE): из набора зоны берётся модель,
  // которая помещается на участок по высоте и ширине; не поместилась ни одна — участок пустой.
  // Дальние упрощённые дома (в дымке) по-прежнему масштабируются под высоту участка.
  const placements = new Map<string, Matrix4[]>()
  const q = new Quaternion()
  const up = new Vector3(0, 1, 0)
  const scaleOf = (m: CityModel) =>
    (MODELS.tall as readonly CityModel[]).includes(m) ? TOWER_SCALE : HOUSE_SCALE
  const fits = (m: CityModel, lot: (typeof lots)[number]) =>
    m.h * scaleOf(m) <= lot.maxH && Math.max(m.w, m.d) * scaleOf(m) <= lot.size
  for (const lot of lots) {
    let model: CityModel
    let scale: number
    if (lot.dist > LOW_DETAIL_FROM) {
      model = pick(MODELS.far, rand)
      const target = lot.maxH * (0.55 + rand() * 0.45)
      scale = Math.min(target / model.h, lot.size / Math.max(model.w, model.d))
    } else {
      // Наборы по предпочтению: в зоне небоскрёбов — небоскрёбы, на четвертях квартала, куда
      // небоскрёб не встаёт, — дома пониже.
      const prefs: (readonly CityModel[])[] =
        lot.maxH <= 4.5
          ? [MODELS.near]
          : lot.maxH <= 16
            ? [MODELS.mid, MODELS.near]
            : [MODELS.tall, MODELS.near]
      const options = prefs.map((set) => set.filter((m) => fits(m, lot))).find((l) => l.length > 0)
      if (!options) continue
      model = pick(options, rand)
      scale = scaleOf(model)
    }
    const m = new Matrix4().compose(
      new Vector3(lot.x, GROUND_Y + CURB, lot.z),
      q.setFromAxisAngle(up, Math.floor(rand() * 4) * (Math.PI / 2)),
      new Vector3(scale, scale, scale),
    )
    const list = placements.get(model.name) ?? []
    list.push(m)
    placements.set(model.name, list)
  }
  return { ground, placements }
}

/** Все копии одной модели City Kit одной InstancedMesh. */
function ModelInstances({ name, matrices }: { name: string; matrices: readonly Matrix4[] }) {
  const { scene } = useGLTF(`${base}${name}.glb`)
  const mesh = useRef<InstancedMesh>(null)
  const { geometry, material } = useMemo(() => {
    scene.updateMatrixWorld(true)
    let found: Mesh | null = null
    scene.traverse((o) => {
      if (!found && (o as Mesh).isMesh) found = o as Mesh
    })
    const src = found as unknown as Mesh
    const g = src.geometry.clone().applyMatrix4(src.matrixWorld)
    return { geometry: g, material: src.material as Material }
  }, [scene])
  useLayoutEffect(() => {
    const m = mesh.current
    if (!m) return
    matrices.forEach((matrix, i) => m.setMatrixAt(i, matrix))
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [matrices])
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return <instancedMesh ref={mesh} args={[geometry, material, matrices.length]} />
}

/** Город вокруг трассы. radius — полудиагональ трассы: дома не ближе её края плюс площадь. */
export function CityScenery({
  center,
  radius,
}: {
  center: readonly [number, number]
  radius: number
}) {
  const { ground, placements } = useMemo(() => layoutCity(radius), [radius])
  useLayoutEffect(() => () => ground.dispose(), [ground])
  return (
    <group position={[center[0], 0, center[1]]}>
      <mesh geometry={ground}>
        <meshStandardMaterial vertexColors flatShading roughness={1} metalness={0} />
      </mesh>
      {/* Без своего Suspense: дома грузятся вместе с уровнем, а не появляются после него. */}
      {[...placements].map(([name, matrices]) => (
        <ModelInstances key={name} name={name} matrices={matrices} />
      ))}
    </group>
  )
}
