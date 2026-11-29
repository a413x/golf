import { Canvas } from '@react-three/fiber'
import { CuboidCollider, Physics, RigidBody, useRapier } from '@react-three/rapier'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Vec3 } from '../core/math'
import { DEFAULT_PHYSICS_CONFIG } from '../core/physics-config'
import { DEBUG_ENABLED, PHYSICS_DEBUG_DEFAULT } from '../debug/flag'
import { events } from '../events'
import { Ball } from './Ball'
import { useBallHandle, type BallHandle } from './ball-handle'
import { FollowCamera } from './camera/FollowCamera'
import { AimIndicator } from './input/AimIndicator'
import { createAimState, useShotInput } from './input/useShotInput'
import { usePhysicsConfig } from './usePhysicsConfig'

const DebugPanel = lazy(() => import('../debug/DebugPanel'))

/** Тестовая площадка этапа 1. TODO(этап 2): заменить на Level из JSON. */
const FLOOR = { width: 4, length: 10 }
const WALL_H = 0.2
const WALL_T = 0.1
const START: Vec3 = [0, DEFAULT_PHYSICS_CONFIG.ball.radius + 0.01, 3.5]

interface WallDef {
  size: Vec3
  position: Vec3
  /** Поворот вокруг вертикали, рад. */
  yaw?: number
}

const hw = FLOOR.width / 2
const hl = FLOOR.length / 2
const WALLS: WallDef[] = [
  // Борта.
  { size: [WALL_T, WALL_H, FLOOR.length], position: [-hw - WALL_T / 2, WALL_H / 2, 0] },
  { size: [WALL_T, WALL_H, FLOOR.length], position: [hw + WALL_T / 2, WALL_H / 2, 0] },
  { size: [FLOOR.width + WALL_T * 2, WALL_H, WALL_T], position: [0, WALL_H / 2, -hl - WALL_T / 2] },
  { size: [FLOOR.width + WALL_T * 2, WALL_H, WALL_T], position: [0, WALL_H / 2, hl + WALL_T / 2] },
  // Препятствия: стенки под углом и узкий проход.
  { size: [1.6, WALL_H, WALL_T], position: [-1, WALL_H / 2, 0.8], yaw: Math.PI / 6 },
  { size: [1.2, WALL_H, WALL_T], position: [1.2, WALL_H / 2, -1.2], yaw: -Math.PI / 4 },
  { size: [1.5, WALL_H, WALL_T], position: [-1.25, WALL_H / 2, -3], yaw: 0 },
  { size: [1.5, WALL_H, WALL_T], position: [1.25, WALL_H / 2, -3], yaw: 0 },
  { size: [0.4, WALL_H, 0.4], position: [0, WALL_H / 2, -1.6], yaw: Math.PI / 4 },
]

function Course() {
  const { surface } = usePhysicsConfig()
  const { rapier } = useRapier()
  const average = rapier.CoefficientCombineRule.Average
  return (
    <RigidBody type="fixed" colliders={false}>
      {/* Пол — один бокс на всю площадь, без стыков. */}
      <CuboidCollider
        args={[hw, 0.1, hl]}
        position={[0, -0.1, 0]}
        friction={surface.greenFriction}
        restitution={surface.greenRestitution}
        frictionCombineRule={average}
        restitutionCombineRule={average}
      />
      <mesh receiveShadow rotation-x={-Math.PI / 2}>
        <planeGeometry args={[FLOOR.width, FLOOR.length]} />
        <meshStandardMaterial color="#4caf50" roughness={0.9} />
      </mesh>
      {WALLS.map((w, i) => (
        <group key={i} position={[...w.position]} rotation-y={w.yaw ?? 0}>
          <CuboidCollider
            args={[w.size[0] / 2, w.size[1] / 2, w.size[2] / 2]}
            friction={surface.wallFriction}
            restitution={surface.wallRestitution}
            frictionCombineRule={average}
            restitutionCombineRule={average}
          />
          <mesh castShadow receiveShadow>
            <boxGeometry args={[...w.size]} />
            <meshStandardMaterial color="#f3ead8" roughness={0.6} />
          </mesh>
        </group>
      ))}
    </RigidBody>
  )
}

/** Ввод удара и индикатор. Данные прицела — в объекте, не в состоянии React. */
function Shooter({ ball }: { ball: BallHandle }) {
  const aim = useMemo(() => createAimState(), [])
  useShotInput(ball, aim)
  return <AimIndicator aim={aim} />
}

/** Отладочные клавиши: R — мяч на старт. TODO(волна 3): restartHole() в сторе. */
function useDebugKeys(ball: BallHandle) {
  useEffect(() => {
    if (!DEBUG_ENABLED) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyR') return
      const body = ball.body.current
      if (!body) return
      body.setTranslation({ x: START[0], y: START[1], z: START[2] }, true)
      body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      ball.status.canShoot = true
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ball])
}

/** Телеметрия удара для подстройки: сила, путь и время качения в консоль. */
function useShotTelemetry(ball: BallHandle) {
  const shot = useRef<{ from: Vec3; power: number }>({ from: START, power: 0 })
  useEffect(
    () =>
      events.on('shot', ({ power }) => {
        const p = ball.body.current?.translation()
        shot.current = { from: p ? [p.x, p.y, p.z] : START, power }
      }),
    [ball],
  )
  return useCallback((to: Vec3, steps: number) => {
    if (!DEBUG_ENABLED) return
    const { from, power } = shot.current
    const dist = Math.hypot(to[0] - from[0], to[2] - from[2])
    console.info(
      `удар: сила ${power.toFixed(2)}, путь ${dist.toFixed(2)} м, ${(steps / 60).toFixed(2)} с`,
    )
  }, [])
}

export function Game() {
  const config = usePhysicsConfig()
  const ball = useBallHandle()
  const [physicsDebug, setPhysicsDebug] = useState(PHYSICS_DEBUG_DEFAULT)
  useDebugKeys(ball)
  const onStopped = useShotTelemetry(ball)

  return (
    <>
      <Canvas shadows onContextMenu={(e) => e.preventDefault()}>
        <color attach="background" args={['#bfe3f5']} />
        <ambientLight intensity={0.7} />
        <directionalLight
          position={[4, 8, 3]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-7}
          shadow-camera-right={7}
          shadow-camera-top={7}
          shadow-camera-bottom={-7}
        />
        {/* Фиксированный шаг 1/60 с аккумулятором: физика не зависит от частоты кадров (N-11). */}
        <Physics
          timeStep={1 / 60}
          interpolate
          gravity={[0, -config.world.gravity, 0]}
          debug={physicsDebug}
        >
          <Course />
          <Ball handle={ball} start={START} onStopped={onStopped} />
        </Physics>
        <Shooter ball={ball} />
        <FollowCamera ball={ball} />
      </Canvas>
      {DEBUG_ENABLED && (
        <Suspense fallback={null}>
          <DebugPanel physicsDebug={physicsDebug} onPhysicsDebug={setPhysicsDebug} />
        </Suspense>
      )}
    </>
  )
}
