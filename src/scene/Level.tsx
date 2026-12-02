import { useGLTF } from '@react-three/drei'
import { CuboidCollider, RigidBody, TrimeshCollider, useRapier } from '@react-three/rapier'
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { BufferGeometry, Mesh, Vector3, type Material } from 'three'
import type { ColliderDef, SurfaceMaterial } from '../core/colliders'
import type { Course, CourseTileDef, PlacedTile } from '../core/course'
import { collisionGroupsFor, FLOOR_COLLISION_GROUPS } from './collision-groups'
import { usePhysicsConfig } from './usePhysicsConfig'
import { HoleDecor } from './HoleDecor'
import { ALL_MODELS, rollVertex, TILE_CATALOG } from './tiles/catalog'
import {
  fadeMaterials,
  insideBox,
  ownMaterials,
  splitFadePart,
  type SeeThroughBox,
} from './see-through'
import { applyTheme, useLevelTheme, useThemeReady } from './theme'
import { buildObstacleObject } from './elements/obstacle-model'
import { rotateY, tileDefOf } from '../core/course'
import type { BallHandle } from './ball-handle'

const base = import.meta.env.BASE_URL
const url = (path: string) => `${base}${path}`

ALL_MODELS.forEach((m) => useGLTF.preload(url(m)))

/** Модель Kenney. Сцена GLTF клонируется: один тайл может стоять в нескольких клетках. */
function Model({
  path,
  materials,
  fadePart,
  rawGeometry,
}: {
  path: string
  materials?: Set<Material>
  fadePart?: SeeThroughBox
  /**
   * Сплайн-детали Kenney: у узла модели в GLB сдвиг на 1 м вниз, а коллайдеры собраны из геометрии
   * без него (scripts/gen-track-meshes.py). Сдвиг узлов обнуляется — модель совпадает с физикой.
   */
  rawGeometry?: boolean
}) {
  const { scene } = useGLTF(url(path))
  const theme = useLevelTheme()
  const clone = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => {
      o.castShadow = true
      o.receiveShadow = true
      if (rawGeometry && o !== c) o.position.set(0, 0, 0)
    })
    applyTheme(c, theme)
    // Прозрачной становится только часть модели (блок тоннеля), если она задана.
    if (materials) {
      if (fadePart) splitFadePart(c, fadePart, materials)
      else ownMaterials(c, materials)
    }
    return c
  }, [scene, theme, materials, fadePart, rawGeometry])
  return <primitive object={clone} />
}

/**
 * Деталь бочки: вершины модели Kenney переносятся в координаты бочки (rollVertex) — с осью закрутки
 * на высоте центра мяча, как у коллайдеров; нормали поворачиваются вместе с деталью.
 */
function RollPiece({ piece }: { piece: NonNullable<CourseTileDef['pieces']>[number] }) {
  const { scene } = useGLTF(url(piece.model))
  const theme = useLevelTheme()
  const object = useMemo(() => {
    const c = scene.clone(true)
    const a = (piece.rollDeg * Math.PI) / 180
    c.traverse((o) => {
      if (o !== c) o.position.set(0, 0, 0)
      o.castShadow = true
      o.receiveShadow = true
      if (!(o instanceof Mesh)) return
      const g = (o.geometry as BufferGeometry).clone()
      const pos = g.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = rollVertex(pos.getX(i), pos.getY(i), pos.getZ(i), piece)
        pos.setXYZ(i, x, y, z)
      }
      const nrm = g.getAttribute('normal')
      if (nrm) {
        for (let i = 0; i < nrm.count; i++) {
          const x = nrm.getX(i)
          const y = nrm.getY(i)
          nrm.setXY(i, x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a))
        }
      }
      g.computeBoundingSphere()
      o.geometry = g
    })
    applyTheme(c, theme)
    return c
  }, [scene, theme, piece])
  return <primitive object={object} />
}

/** Дополнительная деталь тайла (`decor` в каталоге): вырезка из другой модели Kenney. */
function Decor({ decor }: { decor: NonNullable<CourseTileDef['decor']> }) {
  const { scene } = useGLTF(url(decor.model))
  const theme = useLevelTheme()
  const object = useMemo(() => {
    const o = buildObstacleObject(scene, { path: decor.model, clip: decor.clip })
    applyTheme(o, theme)
    return o
  }, [scene, theme, decor])
  return <primitive object={object} />
}

/** Тайл, сквозь который должно быть видно мяч (тоннели, замок): прозрачность по боксу тайла. */
function useSeeThrough(tile: PlacedTile, box: SeeThroughBox | undefined, ball: BallHandle) {
  const materials = useMemo(() => new Set<Material>(), [])
  const state = useMemo(() => ({ opacity: 1, ball: new Vector3() }), [])
  useFrame((_, dt) => {
    const mesh = ball.mesh.current
    if (!box || !mesh) return
    mesh.getWorldPosition(state.ball)
    const local = rotateY(
      [
        state.ball.x - tile.position[0],
        state.ball.y - tile.position[1],
        state.ball.z - tile.position[2],
      ],
      -tile.yaw,
    )
    fadeMaterials(materials, state, insideBox(box, local), dt)
  })
  return box ? materials : undefined
}

function useSurface() {
  const { surface } = usePhysicsConfig()
  const { rapier } = useRapier()
  const average = rapier.CoefficientCombineRule.Average
  return (material: SurfaceMaterial = 'green') => ({
    friction: material === 'wall' ? surface.wallFriction : surface.greenFriction,
    restitution: material === 'wall' ? surface.wallRestitution : surface.greenRestitution,
    frictionCombineRule: average,
    restitutionCombineRule: average,
  })
}

function Collider({ def }: { def: ColliderDef }) {
  const surface = useSurface()
  if (def.shape !== 'box') return null // цилиндры понадобятся препятствиям на этапе 4
  return (
    <CuboidCollider
      args={[def.size[0] / 2, def.size[1] / 2, def.size[2] / 2]}
      position={[...def.position]}
      rotation={def.rotation ? [...def.rotation] : undefined}
      {...surface(def.material)}
      collisionGroups={collisionGroupsFor(def.material)}
    />
  )
}

/** Rapier TriMeshFlags.FIX_INTERNAL_EDGES (включает MERGE_DUPLICATE_VERTICES). */
const FIX_INTERNAL_EDGES = 144

/** Пол трассы одной сеткой: мяч не цепляется за рёбра на стыках тайлов. */
function FloorMesh({ course }: { course: Course }) {
  const surface = useSurface()
  const args = useMemo(
    () => [
      new Float32Array(course.floorMesh.vertices),
      new Uint32Array(course.floorMesh.indices),
      // Третий аргумент @react-three/rapier передаёт в ColliderDesc.trimesh как есть.
      FIX_INTERNAL_EDGES,
    ],
    [course],
  )
  return (
    <TrimeshCollider
      args={args as never}
      {...surface('green')}
      collisionGroups={FLOOR_COLLISION_GROUPS}
    />
  )
}

/** Сплайн-детали: пол и бортики — сетки из геометрии моделей (course.trackFloor / trackWalls). */
function TrackColliders({ course }: { course: Course }) {
  const surface = useSurface()
  const mesh = (flat: readonly number[]) => [
    new Float32Array(flat),
    Uint32Array.from({ length: flat.length / 3 }, (_, i) => i),
    FIX_INTERNAL_EDGES,
  ]
  const floor = useMemo(() => mesh(course.trackFloor), [course])
  const walls = useMemo(() => mesh(course.trackWalls), [course])
  // Пустая сетка роняет Rapier: каждую создаём, только если в ней есть треугольники.
  return (
    <>
      {course.trackFloor.length > 0 && (
        <TrimeshCollider
          args={floor as never}
          {...surface('green')}
          collisionGroups={FLOOR_COLLISION_GROUPS}
        />
      )}
      {course.trackWalls.length > 0 && (
        <TrimeshCollider
          args={walls as never}
          {...surface('wall')}
          collisionGroups={collisionGroupsFor('wall')}
        />
      )}
    </>
  )
}

function Tile({ tile, ball }: { tile: PlacedTile; ball: BallHandle }) {
  const def = tileDefOf(TILE_CATALOG, tile.type)!
  const materials = useSeeThrough(tile, def.seeThrough, ball)
  return (
    <group position={[...tile.position]} rotation-y={tile.yaw}>
      {def.pieces ? (
        def.pieces.map((p, i) => <RollPiece key={i} piece={p} />)
      ) : (
        <Model
          path={def.model}
          materials={materials}
          fadePart={def.fadePart}
          rawGeometry={Boolean(def.track)}
        />
      )}
      {def.decor && <Decor decor={def.decor} />}
      {tile.colliders.map((c, i) => (
        <Collider key={i} def={c} />
      ))}
    </group>
  )
}

/**
 * Трасса уровня: модели Kenney и коллайдеры из core/course.ts (architecture §6).
 * Визуал и физика разделены: модели только рисуются, коллайдеры — примитивы.
 */
export function Level({ course, ball }: { course: Course; ball: BallHandle }) {
  // Атлас темы должен загрузиться до моделей: иначе трасса первые мгновения чёрная.
  useThemeReady(useLevelTheme())
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <FloorMesh course={course} />
        <TrackColliders course={course} />
        {course.floors.map((f, i) => (
          <Collider key={`f${i}`} def={f} />
        ))}
        {course.tiles.map((t) => (
          <Tile key={`${t.cell[0]},${t.cell[1]}@${t.level}`} tile={t} ball={ball} />
        ))}
        {course.holes.map((h, i) => (
          <group key={`h${i}`}>
            {h.colliders.map((c, j) => (
              <Collider key={j} def={c} />
            ))}
            <CuboidCollider
              sensor
              args={[h.sensor.size[0] / 2, h.sensor.size[1] / 2, h.sensor.size[2] / 2]}
              position={[...h.sensor.position]}
              onIntersectionEnter={({ other }) => {
                if (other.rigidBody === ball.body.current) ball.inCup.current = true
              }}
              onIntersectionExit={({ other }) => {
                if (other.rigidBody === ball.body.current) ball.inCup.current = false
              }}
            />
          </group>
        ))}
      </RigidBody>
      {course.holes.map((h, i) => (
        <HoleDecor key={`decor${i}`} position={h.position} />
      ))}
    </>
  )
}
