import { Canvas } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { buildCourse, KILL_Y } from '../core/course'
import { DEFAULT_PHYSICS_CONFIG } from '../core/physics-config'
import { DEBUG_ENABLED, PHYSICS_DEBUG_DEFAULT } from '../debug/flag'
import { events } from '../events'
import { gameStore, levels, useGame } from '../stores/game'
import { Ball } from './Ball'
import { placeBall, useBallHandle, type BallHandle } from './ball-handle'
import { FollowCamera } from './camera/FollowCamera'
import { BallTrail, Particles } from './effects'
import { AimIndicator } from './input/AimIndicator'
import { createAimState, useShotInput } from './input/useShotInput'
import { Level } from './Level'
import { TILE_CATALOG } from './tiles/catalog'
import { usePhysicsConfig } from './usePhysicsConfig'

const DebugPanel = lazy(() => import('../debug/DebugPanel'))

/** Сколько мяч лежит в лунке до экрана результата. */
const HOLED_DELAY_MS = 1200
/** Пауза перед возвратом мяча после аута. */
const RESPAWN_DELAY_MS = 900

/** Ввод удара и индикатор. Данные прицела — в объекте, не в состоянии React. */
function Shooter({ ball }: { ball: BallHandle }) {
  const aim = useMemo(() => createAimState(), [])
  useShotInput(ball, aim)
  return <AimIndicator aim={aim} />
}

/**
 * Реакция сцены на фазы: ставит мяч на старт при загрузке уровня, возвращает после аута,
 * держит мяч в лунке перед экраном результата (architecture §4).
 */
function usePhaseDriver(ball: BallHandle, start: readonly [number, number, number]) {
  const phase = useGame((s) => s.phase)
  const paused = useGame((s) => s.paused)

  useEffect(() => {
    const game = gameStore.getState()
    if (phase === 'loading') {
      // Уровень уже смонтирован в этом рендере: ставим мяч и сообщаем store.
      placeBall(ball, start)
      game.levelLoaded(start)
      return
    }
    if (paused) return
    if (phase === 'outOfBounds') {
      const t = window.setTimeout(() => {
        placeBall(ball, gameStore.getState().lastRestPosition)
        gameStore.getState().respawned()
      }, RESPAWN_DELAY_MS)
      return () => window.clearTimeout(t)
    }
    if (phase === 'holed') {
      const t = window.setTimeout(() => gameStore.getState().holeAnimationDone(), HOLED_DELAY_MS)
      return () => window.clearTimeout(t)
    }
  }, [phase, paused, ball, start])
}

/** Отладочная клавиша R — начать лунку заново. */
function useDebugKeys() {
  useEffect(() => {
    if (!DEBUG_ENABLED) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyR') gameStore.getState().restartHole()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Счётчик загрузок уровня: камера пересоздаётся и встаёт за мячом при каждом старте лунки. */
function useLoadCount() {
  const phase = useGame((s) => s.phase)
  const [count, setCount] = useState(0)
  const [prev, setPrev] = useState(phase)
  if (phase !== prev) {
    setPrev(phase)
    if (phase === 'loading') setCount((c) => c + 1)
  }
  return count
}

export function Game() {
  const config = usePhysicsConfig()
  const ball = useBallHandle()
  const levelIndex = useGame((s) => s.levelIndex)
  const paused = useGame((s) => s.paused)
  const [physicsDebug, setPhysicsDebug] = useState(PHYSICS_DEBUG_DEFAULT)
  const level = levels[levelIndex] ?? levels[0]!
  const course = useMemo(
    () => buildCourse(level, TILE_CATALOG, DEFAULT_PHYSICS_CONFIG.ball.radius),
    [level],
  )
  const loads = useLoadCount()
  usePhaseDriver(ball, course.start)
  useDebugKeys()
  useEffect(() => {
    if (DEBUG_ENABLED) Object.assign(window, { __golfBall: ball })
  }, [ball])

  const onStopped = (position: readonly [number, number, number]) => {
    const game = gameStore.getState()
    if (ball.inCup.current) game.holed()
    else game.ballStopped(position)
  }

  const onOut = () => {
    const p = ball.body.current?.translation()
    if (p) events.emit('outOfBounds', {})
    gameStore.getState().outOfBounds()
  }

  return (
    <>
      <Canvas shadows onContextMenu={(e) => e.preventDefault()}>
        <color attach="background" args={['#bfe3f5']} />
        <ambientLight intensity={0.8} />
        <directionalLight
          position={[4, 8, 3]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-8}
          shadow-camera-right={8}
          shadow-camera-top={8}
          shadow-camera-bottom={-8}
        />
        <Suspense fallback={null}>
          {/* Фиксированный шаг 1/60 с аккумулятором: физика не зависит от частоты кадров (N-11). */}
          <Physics
            timeStep={1 / 60}
            interpolate
            paused={paused}
            gravity={[0, -config.world.gravity, 0]}
            debug={physicsDebug}
          >
            <Level key={level.id} course={course} ball={ball} />
            <Ball
              handle={ball}
              start={course.start}
              killY={KILL_Y}
              onStopped={onStopped}
              onOut={onOut}
            />
          </Physics>
        </Suspense>
        <Shooter ball={ball} />
        <FollowCamera key={loads} ball={ball} initialYaw={course.cameraYaw} />
        <BallTrail target={ball.mesh} width={0.3} />
        <Particles ballRef={ball.mesh} />
      </Canvas>
      {DEBUG_ENABLED && (
        <Suspense fallback={null}>
          <DebugPanel physicsDebug={physicsDebug} onPhysicsDebug={setPhysicsDebug} />
        </Suspense>
      )}
    </>
  )
}
