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
import { Vector3, type Material, type Mesh } from 'three'
import type { ColliderDef, SurfaceMaterial } from '../../core/colliders'
import { cellCenter, degToRad, rotateY } from '../../core/course'
import { obstaclePose, type Pose } from '../../core/obstacle-motion'
import { DEBUG_ENABLED } from '../../debug/flag'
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
    if (materials) {
      // Свои копии материалов: прозрачность не должна задеть другие модели из того же GLB.
      o.traverse((child) => {
        const mesh = child as Mesh
        if (!mesh.isMesh) return
        const own = Array.isArray(mesh.material)
          ? mesh.material.map((m) => m.clone())
          : mesh.material.clone()
        mesh.material = own
        for (const m of Array.isArray(own) ? own : [own]) materials.add(m)
      })
    }
    return o
  }, [scene, def, materials, theme])
  return <primitive object={object} />
}

/** Прозрачность препятствия, когда мяч внутри: видно мяч и куда целиться. */
const SEE_THROUGH_OPACITY = 0.25
const SEE_THROUGH_SHARPNESS = 8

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
    const [x, y, z] = rotateY(
      [state.ball.x - cx, state.ball.y, state.ball.z - cz],
      -degToRad(element.rot),
    )
    const inside =
      x >= box.min[0] &&
      x <= box.max[0] &&
      y >= box.min[1] &&
      y <= box.max[1] &&
      z >= box.min[2] &&
      z <= box.max[2]
    const target = inside ? SEE_THROUGH_OPACITY : 1
    state.opacity +=
      (target - state.opacity) * (1 - Math.exp(-SEE_THROUGH_SHARPNESS * Math.min(dt, 0.1)))
    const opaque = state.opacity > 0.99
    for (const m of materials) {
      m.transparent = !opaque
      m.depthWrite = opaque
      m.opacity = opaque ? 1 : state.opacity
    }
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
const toQuat = ([x, y, z, w]: Pose['rotation']) => ({ x, y, z, w })

function Obstacle({ element, ctx, def }: ElementProps<'obstacle'> & { def: ObstacleDef }) {
  const body = useRef<RapierRigidBody>(null)
  const lastTime = useRef(Number.NaN)
  const { pivot } = def.moving
  // Начальная поза нужна только при монтировании, дальше позу ведёт шаг физики.
  const [initial] = useState(() => obstaclePose(element, pivot, ctx.levelTime()))
  const materials = useSeeThrough(def, element, ctx)

  useBeforePhysicsStep(() => {
    const b = body.current
    if (!b) return
    const t = ctx.levelTime()
    const pose = obstaclePose(element, pivot, t)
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
          position={[...cellCenter(element.cell)]}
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
