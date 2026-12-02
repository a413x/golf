/**
 * Телепорт (F-33, architecture §6 «Элементы трасс»): пара порталов вход–выход.
 *
 * Логика — core/teleport.ts: каждым шагом физики в фазе rolling путь мяча за шаг проверяется
 * на пересечение с зоной входа (цилиндр на высоте мяча — «сенсор» без Rapier-коллайдера: так
 * быстрый мяч не проскакивает зону, а поведение одинаково в игре и в тестах на Rapier в node).
 * Мяч переносится в центр выхода, скорость и вращение поворачиваются в базис выхода.
 * Состояние общее для всех телепортов уровня (TeleportTracker на мяч), поэтому выход, совпавший
 * со входом другого телепорта, не перебрасывает мяч обратно, пока тот из него не выкатится.
 *
 * Визуал без внешних ассетов: полукольцо-арка, вихрь внутри неё (свой шейдер) и светящееся кольцо
 * на полу. Вход фиолетовый, вихрь закручивается внутрь; выход оранжевый, со стрелками по
 * направлению выхода. На кадр скачка мяч прячется: рендер интерполирует позицию между шагами
 * и иначе на один кадр нарисовал бы мяч посередине между порталами.
 */
import { useFrame } from '@react-three/fiber'
import { useAfterPhysicsStep, useBeforePhysicsStep } from '@react-three/rapier'
import { useEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending,
  CircleGeometry,
  DoubleSide,
  ShaderMaterial,
  Color,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from 'three'
import type { Vec3 } from '../../core/math'
import { getPhysicsConfig } from '../../core/physics-config'
import {
  createTeleportTracker,
  portalFrame,
  portalLift,
  PORTAL_RADIUS,
  releaseIgnored,
  teleportStep,
  type PortalFrame,
  type TeleportTracker,
} from '../../core/teleport'
import { events } from '../../events'
import { gameStore } from '../../stores/game'
import type { BallHandle } from '../ball-handle'
import type { ElementModule, ElementProps } from './types'

/** Палитра порталов: основной цвет и светлый для вихря. */
const ENTRY = { main: '#8b5cf6', light: '#e3d4ff' }
const EXIT = { main: '#ff8a2a', light: '#ffe2b8' }
/** Радиус арки по оси трубки и толщина трубки, м. Ниже PORTAL_HEIGHT, мяч проходит под верхом. */
const ARCH_RADIUS = 0.27
const ARCH_TUBE = 0.022
/** Мяч невидим столько кадров после скачка. */
const HIDE_FRAMES = 2

/** Общее состояние телепортов: одно на мяч (все телепорты уровня видят переносы друг друга). */
const trackers = new WeakMap<BallHandle, TeleportTracker>()
function trackerFor(ball: BallHandle): TeleportTracker {
  let t = trackers.get(ball)
  if (!t) trackers.set(ball, (t = createTeleportTracker()))
  return t
}

const v3 = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z]

const VORTEX_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
/** Вихрь в полукруге: спиральные полосы, ярче к краю, мягко гаснут к центру и к полу. */
const VORTEX_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uDir;
  uniform vec3 uMain;
  uniform vec3 uLight;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);
    float spiral = sin(a * 3.0 + r * 9.0 * uDir - uTime * 4.0);
    float bands = smoothstep(0.2, 1.0, spiral);
    vec3 col = mix(uMain, uLight, bands * 0.8 + pow(r, 3.0) * 0.4);
    float alpha = (0.35 + 0.65 * bands) * smoothstep(1.0, 0.82, r) * (0.35 + 0.65 * r);
    alpha *= smoothstep(0.0, 0.08, p.y + 0.02);
    gl_FragColor = vec4(col, alpha);
  }
`

function Portal({ frame, kind }: { frame: PortalFrame; kind: 'entry' | 'exit' }) {
  const palette = kind === 'entry' ? ENTRY : EXIT
  const vortex = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VORTEX_VERTEX,
        fragmentShader: VORTEX_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          // Вход закручивается внутрь, выход — наружу.
          uDir: { value: kind === 'entry' ? 1 : -1 },
          uMain: { value: new Color(palette.main) },
          uLight: { value: new Color(palette.light) },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
      }),
    [kind, palette],
  )
  /** Полукруг вихря, чуть меньше арки. */
  const disc = useMemo(() => new CircleGeometry(ARCH_RADIUS - ARCH_TUBE, 40, 0, Math.PI), [])
  const ring = useRef<MeshBasicMaterial>(null)
  const chevrons = useRef<Group>(null)

  useEffect(
    () => () => {
      vortex.dispose()
      disc.dispose()
    },
    [vortex, disc],
  )

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    vortex.uniforms.uTime!.value = t
    if (ring.current) ring.current.opacity = 0.45 + 0.25 * Math.sin(t * 3)
    // Стрелки выхода бегут вперёд и гаснут.
    chevrons.current?.children.forEach((c, i) => {
      const k = (t * 0.8 + i / 3) % 1
      c.position.z = 0.12 + k * 0.3
      ;((c as Mesh).material as MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.8
    })
  })

  const [x, y, z] = frame.center
  return (
    <group position={[x, y, z]} rotation-y={frame.yaw}>
      {/* Арка: верхняя половина тора, плоскость поперёк направления портала. */}
      <mesh castShadow>
        <torusGeometry args={[ARCH_RADIUS, ARCH_TUBE, 12, 40, Math.PI]} />
        <meshStandardMaterial
          color={palette.main}
          emissive={palette.main}
          emissiveIntensity={0.6}
          roughness={0.35}
          metalness={0.2}
        />
      </mesh>
      {/* Опоры арки на полу. */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * ARCH_RADIUS, 0.012, 0]}>
          <cylinderGeometry args={[ARCH_TUBE * 1.8, ARCH_TUBE * 2.2, 0.024, 16]} />
          <meshStandardMaterial color={palette.main} roughness={0.5} />
        </mesh>
      ))}
      <mesh geometry={disc} material={vortex} position-y={0.002} />
      {/* Светящееся кольцо на полу: граница зоны входа. */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.003}>
        <ringGeometry args={[PORTAL_RADIUS - 0.025, PORTAL_RADIUS, 48]} />
        <meshBasicMaterial
          ref={ring}
          color={palette.light}
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
        />
      </mesh>
      {kind === 'exit' && (
        <group ref={chevrons} position-y={0.004}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation-x={-Math.PI / 2}>
              {/* Треугольник-стрелка: вершина смотрит по +z группы (направление выхода). */}
              <circleGeometry args={[0.06, 3, -Math.PI / 2]} />
              <meshBasicMaterial
                color={palette.light}
                transparent
                depthWrite={false}
                blending={AdditiveBlending}
                side={DoubleSide}
              />
            </mesh>
          ))}
        </group>
      )}
    </group>
  )
}

function TeleportPair({ element, ctx }: ElementProps<'teleport'>) {
  const tiles = ctx.course.tiles
  const entry = useMemo(
    () => portalFrame(element.in, portalLift(tiles, element.in)),
    [element.in, tiles],
  )
  const exit = useMemo(
    () => portalFrame(element.out, portalLift(tiles, element.out)),
    [element.out, tiles],
  )
  /** Входы всех телепортов уровня: какие из них накрывает точка выхода. */
  const entries = useMemo(
    () =>
      ctx.level.elements.flatMap((e) =>
        e.kind === 'teleport' ? [portalFrame(e.in, portalLift(tiles, e.in)).center] : [],
      ),
    [ctx.level, tiles],
  )
  const tracker = trackerFor(ctx.ball)
  const hidden = useRef(0)

  useBeforePhysicsStep(() => {
    const body = ctx.ball.body.current
    if (!body) return
    const p = v3(body.translation())
    releaseIgnored(tracker, p)
    tracker.prev = gameStore.getState().phase === 'rolling' ? p : null
  })

  useAfterPhysicsStep(() => {
    const body = ctx.ball.body.current
    if (!body || gameStore.getState().phase !== 'rolling') return
    const jump = teleportStep(
      tracker,
      element,
      { position: v3(body.translation()), linvel: v3(body.linvel()), angvel: v3(body.angvel()) },
      getPhysicsConfig().ball.radius,
      entries,
      tiles,
    )
    if (!jump) return
    const [x, y, z] = jump.position
    body.setTranslation({ x, y, z }, true)
    body.setLinvel({ x: jump.linvel[0], y: jump.linvel[1], z: jump.linvel[2] }, true)
    body.setAngvel({ x: jump.angvel[0], y: jump.angvel[1], z: jump.angvel[2] }, true)
    hidden.current = HIDE_FRAMES
    const mesh = ctx.ball.mesh.current
    if (mesh) mesh.visible = false
    events.emit('teleport', { from: jump.from, to: jump.to })
  })

  useFrame(() => {
    if (hidden.current <= 0) return
    if (--hidden.current > 0) return
    const mesh = ctx.ball.mesh.current
    if (mesh) mesh.visible = true
  })

  // Мяч не должен остаться невидимым, если уровень выгрузили в момент скачка.
  useEffect(
    () => () => {
      const mesh = ctx.ball.mesh.current
      if (mesh) mesh.visible = true
    },
    [ctx.ball],
  )

  return (
    <>
      <Portal frame={entry} kind="entry" />
      <Portal frame={exit} kind="exit" />
    </>
  )
}

export const elementModule: ElementModule<'teleport'> = {
  kind: 'teleport',
  Component: TeleportPair,
}
