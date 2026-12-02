import { Canvas } from '@react-three/fiber'
import { Physics, useBeforePhysicsStep } from '@react-three/rapier'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildCourse, floorHeightAt, isInCup, KILL_Y } from '../core/course'
import type { Vec3 } from '../core/math'
import { DEFAULT_PHYSICS_CONFIG } from '../core/physics-config'
import { DEBUG_ENABLED, EXPOSE_API, PHYSICS_DEBUG_DEFAULT } from '../debug/flag'
import { stepHole, stepSet } from '../debug/jump'
import { events } from '../events'
import { currentLevels, gameStore, levelSets, useGame } from '../stores/game'
import { ThemeContext } from './theme'
import { Ball } from './Ball'
import { placeBall, useBallHandle, type BallHandle } from './ball-handle'
import { FollowCamera } from './camera/FollowCamera'
import { BallTrail, Particles } from './effects'
import { AimIndicator } from './input/AimIndicator'
import { createAimState, useShotInput } from './input/useShotInput'
import { Elements } from './elements/Elements'
import type { ElementContext } from './elements/types'
import { SceneBackground, SceneEnvironment } from './Environment'
import { Level } from './Level'
import { Prewarm } from './Prewarm'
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
function usePhaseDriver(
  ball: BallHandle,
  start: readonly [number, number, number],
  ready: boolean,
) {
  const phase = useGame((s) => s.phase)
  const paused = useGame((s) => s.paused)

  useEffect(() => {
    const game = gameStore.getState()
    if (phase === 'loading') {
      // Ждём, пока загрузятся модели, атлас темы и свет уровня (LevelReady): до этого видно
      // только небо и «Загрузка», а не чёрная трасса.
      if (!ready) return
      // Уровень смонтирован: ставим мяч и сообщаем store.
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
  }, [phase, paused, ball, start, ready])
}

/** Часы уровня: шаги физики с загрузки лунки (F-34). Внутри <Physics>, на паузе не идут. */
function LevelClock({ clock }: { clock: { current: number } }) {
  useBeforePhysicsStep((world) => {
    clock.current += world.timestep
  })
  return null
}

/**
 * Сигнал «уровень загружен»: стоит внутри Suspense уровня, поэтому эффект срабатывает, только когда
 * всё в нём (модели, атлас темы, HDR, дома города) загружено и смонтировано.
 */
function LevelReady({ token, onReady }: { token: string; onReady(token: string): void }) {
  useEffect(() => onReady(token), [token, onReady])
  return null
}

/**
 * Отладочные клавиши: R — начать лунку заново; ] и [ — следующая и предыдущая лунка (через границу
 * уровней), с Shift — следующий и предыдущий уровень (debug/jump.ts).
 */
function useDebugKeys() {
  useEffect(() => {
    if (!DEBUG_ENABLED) return
    const onKey = (e: KeyboardEvent) => {
      // Не мешаем вводу в полях панели leva.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.code === 'KeyR') gameStore.getState().restartHole()
      else if (e.code === 'BracketRight') (e.shiftKey ? stepSet : stepHole)(1)
      else if (e.code === 'BracketLeft') (e.shiftKey ? stepSet : stepHole)(-1)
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
  const setIndex = useGame((s) => s.setIndex)
  const holes = currentLevels({ setIndex })
  const level = holes[levelIndex] ?? holes[0]!
  const theme = levelSets[setIndex]?.theme ?? 'park'
  const course = useMemo(
    () => buildCourse(level, TILE_CATALOG, DEFAULT_PHYSICS_CONFIG.ball.radius),
    [level],
  )
  const floorAt = useCallback(
    (x: number, z: number, y: number) => floorHeightAt(course, x, z, y),
    [course],
  )
  const overview = useMemo(() => {
    const { min, max } = course.bounds
    const center = [(min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2] as const
    const radius = Math.hypot(max[0] - min[0], max[2] - min[2]) / 2
    return { center, radius }
  }, [course])
  const loads = useLoadCount()
  const levelKey = `${level.id}:${theme}`
  const [readyKey, setReadyKey] = useState<string | null>(null)
  const clock = useRef(0)
  // Часы уровня обнуляются при каждой загрузке лунки.
  useEffect(() => {
    clock.current = 0
  }, [loads])
  usePhaseDriver(ball, course.start, readyKey === levelKey)
  useDebugKeys()
  useEffect(() => {
    if (EXPOSE_API) Object.assign(window, { __golfBall: ball })
  }, [ball])

  const onStopped = (position: readonly [number, number, number]) => {
    const game = gameStore.getState()
    if (ball.inCup.current || isInCup(course, position)) game.holed()
    else game.ballStopped(position)
  }

  const ballLost = (reason: 'water' | 'outOfBounds', position: Vec3) => {
    const game = gameStore.getState()
    if (game.phase !== 'rolling') return
    if (reason === 'water') events.emit('water', { position })
    else events.emit('outOfBounds', {})
    game.outOfBounds()
  }

  const onOut = () => {
    const p = ball.body.current?.translation()
    ballLost('outOfBounds', p ? [p.x, p.y, p.z] : course.start)
  }

  const ctx: ElementContext = {
    level,
    course,
    ball,
    levelTime: () => clock.current,
    ballLost,
  }

  return (
    <>
      {/* "percentage" — PCFShadowMap: PCFSoftShadowMap в этой версии three удалён. */}
      <Canvas
        shadows="percentage"
        onContextMenu={(e) => e.preventDefault()}
        onCreated={({ gl }) => {
          // Проверка ошибок шейдеров синхронно ждёт компиляцию при первом использовании
          // программы — первый удар подлагивал. В production она не нужна.
          gl.debug.checkShaderErrors = import.meta.env.DEV
        }}
      >
        <ThemeContext.Provider value={theme}>
          <SceneBackground theme={theme} />
          {/* Одна граница загрузки на весь уровень: трасса, свет и окружение появляются вместе. */}
          <Suspense fallback={null}>
            <SceneEnvironment course={course} theme={theme} />
            {/* Фиксированный шаг 1/60 с аккумулятором: физика не зависит от частоты кадров (N-11). */}
            <Physics
              timeStep={1 / 60}
              interpolate
              paused={paused}
              gravity={[0, -config.world.gravity, 0]}
              debug={physicsDebug}
            >
              <LevelClock clock={clock} />
              <Level key={level.id} course={course} ball={ball} />
              <Elements key={`e-${level.id}`} ctx={ctx} />
              <Ball
                handle={ball}
                start={course.start}
                killY={KILL_Y}
                floorAt={floorAt}
                loops={course.loops}
                barrels={course.barrels}
                onStopped={onStopped}
                onOut={onOut}
              />
            </Physics>
            {/* Внутри Suspense: прогрев после загрузки моделей уровня. */}
            <Prewarm token={`${level.id}:${loads}`} />
            <LevelReady token={levelKey} onReady={setReadyKey} />
          </Suspense>
          <Shooter ball={ball} />
          <FollowCamera key={loads} ball={ball} initialYaw={course.cameraYaw} overview={overview} />
          <BallTrail target={ball.mesh} width={0.3} />
          <Particles ballRef={ball.mesh} />
        </ThemeContext.Provider>
      </Canvas>
      {DEBUG_ENABLED && (
        <Suspense fallback={null}>
          <DebugPanel physicsDebug={physicsDebug} onPhysicsDebug={setPhysicsDebug} />
        </Suspense>
      )}
    </>
  )
}
