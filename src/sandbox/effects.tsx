// Точка входа dev-страницы, а не модуль компонентов: fast refresh здесь не нужен.
/* oxlint-disable react/only-export-components */
/**
 * Dev-песочница звука и эффектов: /sandbox/effects.html.
 * Мяч едет по кинематической траектории, кнопки шлют события в шину.
 */
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Vector3, type Mesh } from 'three'
import { createSoundSystem, type SoundSystem } from '../audio/sound'
import type { Vec3 } from '../core/math'
import { events, type GameEvents } from '../events'
import { BallTrail } from '../scene/effects/BallTrail'
import {
  getShakeOffset,
  initCameraShake,
  setShakeReduceMotion,
} from '../scene/effects/camera-shake'
import { Particles } from '../scene/effects/Particles'

const settings = { volume: 0.8, muted: false, reduceMotion: false }
setShakeReduceMotion(() => settings.reduceMotion)
initCameraShake()

const WATER: Vec3 = [3.2, 0, -1.5]
const HOLE: Vec3 = [-3.2, 0, -1.5]
const BALL_R = 0.1

/** Управление мячом из DOM-кнопок. */
const ballControl = {
  speed: 1,
  moving: true,
  /** Мяч стоит в этой точке до этого времени (после воды, лунки, телепорта). */
  pinUntil: 0,
  pinAt: new Vector3(),
}

function pinBall(at: Vec3, seconds: number) {
  ballControl.pinAt.set(at[0], at[1] + BALL_R, at[2])
  ballControl.pinUntil = performance.now() / 1000 + seconds
}

function Ball({ ballRef }: { ballRef: React.RefObject<Mesh | null> }) {
  const phase = useRef(0)
  const clock = useRef(0)
  useFrame((_, delta) => {
    const ball = ballRef.current
    if (!ball) return
    const now = performance.now() / 1000
    if (now < ballControl.pinUntil) {
      ball.position.copy(ballControl.pinAt)
      return
    }
    if (!ballControl.moving) return
    clock.current += delta
    // Скорость то растёт, то падает почти до нуля: видно, как след появляется и гаснет.
    const pace = 0.15 + 0.85 * Math.abs(Math.sin(clock.current * 0.45))
    phase.current += delta * ballControl.speed * pace * 1.6
    const t = phase.current
    ball.position.set(2.6 * Math.sin(t), BALL_R, 1.4 * Math.sin(2 * t) + 0.8)
  })
  return (
    <mesh ref={ballRef} castShadow position={[0, BALL_R, 0]}>
      <sphereGeometry args={[BALL_R, 24, 16]} />
      <meshStandardMaterial color="#ffffff" roughness={0.35} />
    </mesh>
  )
}

function ShakenCamera() {
  const camera = useThree((s) => s.camera)
  const base = useRef(new Vector3(0, 5.5, 8))
  useFrame(() => {
    const [x, y, z] = getShakeOffset()
    camera.position.set(base.current.x + x, base.current.y + y, base.current.z + z)
    camera.lookAt(x, y, z - 0.5)
  })
  return null
}

function Scene({ ballRef }: { ballRef: React.RefObject<Mesh | null> }) {
  return (
    <>
      <color attach="background" args={['#bfe3f5']} />
      <hemisphereLight args={['#ffffff', '#5a7d4a', 0.9]} />
      <directionalLight position={[4, 8, 3]} intensity={1.6} castShadow />
      <ShakenCamera />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[14, 10]} />
        <meshStandardMaterial color="#5cb85c" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[WATER[0], 0.005, WATER[2]]}>
        <circleGeometry args={[0.9, 40]} />
        <meshStandardMaterial color="#3f8fd8" roughness={0.1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[HOLE[0], 0.005, HOLE[2]]}>
        <circleGeometry args={[0.16, 32]} />
        <meshStandardMaterial color="#1d2b1d" />
      </mesh>
      <mesh position={[HOLE[0], 0.6, HOLE[2]]}>
        <cylinderGeometry args={[0.015, 0.015, 1.2]} />
        <meshStandardMaterial color="#eeeeee" />
      </mesh>
      <mesh position={[HOLE[0] + 0.18, 1.08, HOLE[2]]}>
        <boxGeometry args={[0.34, 0.2, 0.01]} />
        <meshStandardMaterial color="#e63946" />
      </mesh>
      <Ball ballRef={ballRef} />
      <BallTrail target={ballRef} />
      <Particles ballRef={ballRef} />
    </>
  )
}

type LogEntry = { id: number; text: string }

function App() {
  const ballRef = useRef<Mesh>(null)
  const sound = useRef<SoundSystem | null>(null)
  const [power, setPower] = useState(0.9)
  const [speed, setSpeed] = useState(9)
  const [volume, setVolume] = useState(settings.volume)
  const [muted, setMuted] = useState(settings.muted)
  const [reduceMotion, setReduceMotion] = useState(settings.reduceMotion)
  const [ballSpeed, setBallSpeed] = useState(1)
  const [moving, setMoving] = useState(true)
  const [log, setLog] = useState<LogEntry[]>([])

  useEffect(() => {
    const s = createSoundSystem({ getSettings: () => settings })
    sound.current = s
    return () => s.dispose()
  }, [])

  useEffect(() => {
    // Журнал всех событий шины, чтобы видеть, что кнопки делают.
    let id = 0
    const keys: (keyof GameEvents)[] = [
      'shot',
      'collision',
      'water',
      'outOfBounds',
      'booster',
      'teleport',
      'holed',
    ]
    const offs = keys.map((k) =>
      events.on(k, (payload) =>
        setLog((l) => [{ id: ++id, text: `${k} ${JSON.stringify(payload)}` }, ...l].slice(0, 8)),
      ),
    )
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    settings.volume = volume
    settings.muted = muted
    settings.reduceMotion = reduceMotion
    sound.current?.syncSettings()
  }, [volume, muted, reduceMotion])

  useEffect(() => {
    ballControl.speed = ballSpeed
    ballControl.moving = moving
  }, [ballSpeed, moving])

  const ballPos = (): Vec3 => {
    const p = ballRef.current?.position
    return p ? [p.x, 0, p.z] : [0, 0, 0]
  }

  const holed = (strokes: number, par: number) => {
    pinBall(HOLE, 2.5)
    // Мяч сначала переезжает в лунку, событие — на следующем кадре.
    requestAnimationFrame(() => events.emit('holed', { strokes, par }))
  }

  return (
    <>
      <Canvas shadows camera={{ fov: 50, position: [0, 5.5, 8] }}>
        <Scene ballRef={ballRef} />
      </Canvas>
      <div style={panel}>
        <b>Песочница эффектов</b>
        <Row>
          <button onClick={() => events.emit('shot', { power })}>shot</button>
          <Slider label="power" min={0} max={1} step={0.05} value={power} onChange={setPower} />
        </Row>
        <Row>
          <button onClick={() => events.emit('collision', { speed, kind: 'wall' })}>wall</button>
          <button onClick={() => events.emit('collision', { speed, kind: 'obstacle' })}>
            obstacle
          </button>
          <button
            title="10 событий в одном кадре: должен прозвучать один стук"
            onClick={() => {
              for (let i = 0; i < 10; i++) events.emit('collision', { speed, kind: 'wall' })
            }}
          >
            ×10
          </button>
        </Row>
        <Slider label="speed" min={0} max={14} step={0.5} value={speed} onChange={setSpeed} />
        <Row>
          <button
            onClick={() => {
              pinBall(WATER, 1.5)
              events.emit('water', { position: WATER })
            }}
          >
            water
          </button>
          <button onClick={() => events.emit('outOfBounds', {})}>outOfBounds</button>
          <button onClick={() => events.emit('booster', {})}>booster</button>
          <button
            onClick={() => {
              const from = ballPos()
              const to: Vec3 = [-from[0] * 0.8, 0, -from[2] * 0.5 + 0.5]
              pinBall(to, 1)
              events.emit('teleport', { from, to })
            }}
          >
            teleport
          </button>
        </Row>
        <Row>
          <button onClick={() => holed(2, 3)}>holed −1</button>
          <button onClick={() => holed(3, 3)}>holed пар</button>
          <button onClick={() => holed(5, 3)}>holed +2</button>
        </Row>
        <hr />
        <Slider label="громкость" min={0} max={1} step={0.05} value={volume} onChange={setVolume} />
        <label>
          <input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} /> без
          звука
        </label>
        <label>
          <input
            type="checkbox"
            checked={reduceMotion}
            onChange={(e) => setReduceMotion(e.target.checked)}
          />{' '}
          уменьшить движение
        </label>
        <hr />
        <label>
          <input type="checkbox" checked={moving} onChange={(e) => setMoving(e.target.checked)} />{' '}
          мяч едет
        </label>
        <Slider
          label="скорость мяча"
          min={0}
          max={3}
          step={0.1}
          value={ballSpeed}
          onChange={setBallSpeed}
        />
        <hr />
        <div style={{ fontFamily: 'monospace', fontSize: 11 }} data-testid="log">
          {log.map((e) => (
            <div key={e.id}>{e.text}</div>
          ))}
        </div>
      </div>
    </>
  )
}

const panel: React.CSSProperties = {
  position: 'fixed',
  top: 8,
  right: 8,
  width: 300,
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  background: 'rgba(255,255,255,0.9)',
  borderRadius: 8,
  font: '13px system-ui, sans-serif',
}

function Row({ children }: { children: ReactNode }) {
  return <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>{children}</div>
}

function Slider(props: {
  label: string
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
}) {
  return (
    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <span style={{ width: 90 }}>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <span style={{ width: 32 }}>{props.value}</span>
    </label>
  )
}

const style = document.createElement('style')
style.textContent = 'html,body,#root{margin:0;height:100%;overflow:hidden}'
document.head.append(style)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
