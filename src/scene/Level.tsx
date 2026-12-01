import { useGLTF } from '@react-three/drei'
import { CuboidCollider, RigidBody, TrimeshCollider, useRapier } from '@react-three/rapier'
import { useMemo } from 'react'
import type { ColliderDef, SurfaceMaterial } from '../core/colliders'
import type { Course, PlacedTile } from '../core/course'
import { collisionGroupsFor, FLOOR_COLLISION_GROUPS } from './collision-groups'
import { usePhysicsConfig } from './usePhysicsConfig'
import { HoleDecor } from './HoleDecor'
import { ALL_MODELS, TILE_CATALOG } from './tiles/catalog'
import { applyTheme, useLevelTheme } from './theme'
import type { BallHandle } from './ball-handle'

const base = import.meta.env.BASE_URL
const url = (path: string) => `${base}${path}`

ALL_MODELS.forEach((m) => useGLTF.preload(url(m)))

/** Модель Kenney. Сцена GLTF клонируется: один тайл может стоять в нескольких клетках. */
function Model({ path }: { path: string }) {
  const { scene } = useGLTF(url(path))
  const theme = useLevelTheme()
  const clone = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => {
      o.castShadow = true
      o.receiveShadow = true
    })
    applyTheme(c, theme)
    return c
  }, [scene, theme])
  return <primitive object={clone} />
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

function Tile({ tile }: { tile: PlacedTile }) {
  const def = TILE_CATALOG[tile.type]!
  return (
    <group position={[...tile.position]} rotation-y={tile.yaw}>
      <Model path={def.model} />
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
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <FloorMesh course={course} />
        {course.floors.map((f, i) => (
          <Collider key={`f${i}`} def={f} />
        ))}
        {course.tiles.map((t) => (
          <Tile key={`${t.cell[0]},${t.cell[1]}`} tile={t} />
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
