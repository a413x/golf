/**
 * Движущееся препятствие (F-31, F-34): architecture §6, «Элементы трасс».
 * Подвижная часть — kinematicPosition-тело: в useBeforePhysicsStep считаем позу от времени уровня
 * и задаём её через setNextKinematicTranslation/Rotation, тогда Rapier знает скорость тела и мяч
 * отскакивает корректно. На паузе шаги физики не идут — препятствие стоит. Когда время уровня
 * пошло назад («Заново», загрузка лунки), тело переставляется сразу, без «рывка» со скоростью.
 */
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import {
  CuboidCollider,
  CylinderCollider,
  RigidBody,
  useBeforePhysicsStep,
  useRapier,
  type RapierRigidBody,
} from '@react-three/rapier'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Vector3, type Material } from 'three'
import type { ColliderDef, SurfaceMaterial } from '../../core/colliders'
import { cellCenter, degToRad, rotateY, tileAtCell } from '../../core/course'
import type { Vec3 } from '../../core/math'
import { obstaclePose, type Pose } from '../../core/obstacle-motion'
import { DEBUG_ENABLED } from '../../debug/flag'
import { fadeMaterials, insideBox, ownMaterials } from '../see-through'
import { applyTheme, useLevelTheme } from '../theme'
import { usePhysicsConfig } from '../usePhysicsConfig'
import { buildObstacleObject } from './obstacle-model'
import {
  OBSTACLE_CATALOG,
  OBSTACLE_MODELS,
  type ObstacleDef,
  type ObstacleModel,
} from './obstacles-catalog'
import type { ElementProps } from './types'

const base = import.meta.env.BASE_URL
const url = (path: string) => `${base}${path}`

OBSTACLE_MODELS.forEach((m) => useGLTF.preload(url(m)))

/** Материалы препятствия, у которых меняется прозрачность. */
type Materials = Set<Material>

function Model({ def, materials }: { def: ObstacleModel; materials?: Materials }) {
  const { scene } = useGLTF(url(def.path))
  const theme = useLevelTheme()
  const object = useMemo(() => {
    const o = buildObstacleObject(scene, def)
    applyTheme(o, theme)
    if (materials) ownMaterials(o, materials)
    return o
  }, [scene, def, materials, theme])
  return <primitive object={object} />
}

/** Прозрачность препятствия, когда мяч внутри: видно мяч и куда целиться (scene/see-through.ts). */

function useSeeThrough(
  def: ObstacleDef,
  element: ElementProps<'obstacle'>['element'],
  ctx: ElementProps<'obstacle'>['ctx'],
) {
  const materials = useMemo<Materials>(() => new Set(), [])
  const state = useMemo(() => ({ opacity: 1, ball: new Vector3() }), [])
  useFrame((_, dt) => {
    const box = def.seeThrough
    const mesh = ctx.ball.mesh.current
    if (!box || !mesh) return
    mesh.getWorldPosition(state.ball)
    const [cx, , cz] = cellCenter(element.cell)
    const lift = tileAtCell(ctx.course.tiles, element.cell, element.level)?.position[1] ?? 0
    const [x, y, z] = rotateY(
      [state.ball.x - cx, state.ball.y - lift, state.ball.z - cz],
      -degToRad(element.rot),
    )
    fadeMaterials(materials, state, insideBox(box, [x, y, z]), dt)
  })
  return def.seeThrough ? materials : undefined
}

/** Поверхность как у бортиков трассы (scene/Level.tsx). */
function useSurface() {
  const { surface } = usePhysicsConfig()
  const { rapier } = useRapier()
  const average = rapier.CoefficientCombineRule.Average
  return (material: SurfaceMaterial = 'wall') => ({
    friction: material === 'wall' ? surface.wallFriction : surface.greenFriction,
    restitution: material === 'wall' ? surface.wallRestitution : surface.greenRestitution,
    frictionCombineRule: average,
    restitutionCombineRule: average,
  })
}

function Collider({ def }: { def: ColliderDef }) {
  const surface = useSurface()
  if (def.shape === 'cylinder') {
    return (
      <CylinderCollider
        args={[def.height / 2, def.radius]}
        position={[...def.position]}
        {...surface(def.material)}
      />
    )
  }
  return (
    <CuboidCollider
      args={[def.size[0] / 2, def.size[1] / 2, def.size[2] / 2]}
      position={[...def.position]}
      rotation={def.rotation ? [...def.rotation] : undefined}
      {...surface(def.material)}
    />
  )
}

const toVec = ([x, y, z]: Pose['position']) => ({ x, y, z })
/** Центр клетки на высоте тайла. */
const liftedCenter = (cell: readonly [number, number], lift: number): Vec3 => {
  const [x, y, z] = cellCenter(cell)
  return [x, y + lift, z]
}

const toQuat = ([x, y, z, w]: Pose['rotation']) => ({ x, y, z, w })

function Obstacle({ element, ctx, def }: ElementProps<'obstacle'> & { def: ObstacleDef }) {
  const body = useRef<RapierRigidBody>(null)
  const lastTime = useRef(Number.NaN)
  const { pivot } = def.moving
  // Начальная поза нужна только при монтировании, дальше позу ведёт шаг физики.
  // Препятствие стоит на тайле своей клетки: этажи и приподнятые тайлы поднимают его.
  const lift = tileAtCell(ctx.course.tiles, element.cell, element.level)?.position[1] ?? 0
  const lifted = (pose: Pose): Pose => ({
    ...pose,
    position: [pose.position[0], pose.position[1] + lift, pose.position[2]],
  })
  const [initial] = useState(() => lifted(obstaclePose(element, pivot, ctx.levelTime())))
  const materials = useSeeThrough(def, element, ctx)

  useBeforePhysicsStep(() => {
    const b = body.current
    if (!b) return
    const t = ctx.levelTime()
    const pose = lifted(obstaclePose(element, pivot, t))
    const position = toVec(pose.position)
    const rotation = toQuat(pose.rotation)
    if (!(t >= lastTime.current)) {
      // Время пошло назад или это первый шаг: переставляем без скорости.
      b.setTranslation(position, true)
      b.setRotation(rotation, true)
    }
    b.setNextKinematicTranslation(position)
    b.setNextKinematicRotation(rotation)
    lastTime.current = t
  })

  // Отладка: тела препятствий в консоли, `window.__golfObstacles['windmill@0,4']`.
  useEffect(() => {
    if (!DEBUG_ENABLED) return
    const w = window as { __golfObstacles?: Record<string, RapierRigidBody | null> }
    const key = `${element.model}@${element.cell.join(',')}`
    w.__golfObstacles = { ...w.__golfObstacles, [key]: body.current }
    return () => {
      delete w.__golfObstacles?.[key]
    }
  }, [element])

  const yaw = degToRad(element.rot)
  return (
    <>
      {def.base && (
        <RigidBody
          type="fixed"
          colliders={false}
          position={liftedCenter(element.cell, lift)}
          rotation={[0, yaw, 0]}
        >
          <Model def={def.base.model} materials={materials} />
          {def.base.colliders.map((c, i) => (
            <Collider key={i} def={c} />
          ))}
        </RigidBody>
      )}
      <RigidBody
        ref={body}
        type="kinematicPosition"
        colliders={false}
        position={[...initial.position]}
        quaternion={[...initial.rotation]}
      >
        <Model def={def.moving.model} materials={materials} />
        {def.moving.colliders.map((c, i) => (
          <Collider key={i} def={c} />
        ))}
      </RigidBody>
    </>
  )
}

export function ObstacleElement({ element, ctx }: ElementProps<'obstacle'>) {
  const def = OBSTACLE_CATALOG[element.model]
  if (!def) {
    if (import.meta.env.DEV) console.warn(`Нет препятствия «${element.model}» в каталоге`)
    return null
  }
  return <Obstacle element={element} ctx={ctx} def={def} />
}
