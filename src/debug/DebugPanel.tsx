import { Stats } from '@react-three/drei'
import { button, Leva, useControls } from 'leva'
import { useEffect } from 'react'
import {
  DEFAULT_PHYSICS_CONFIG,
  getPhysicsConfig,
  updatePhysicsConfig,
  type PhysicsConfig,
} from '../core/physics-config'
import { gameStore } from '../stores/game'
import { holeOptions, jumpToHole, stepHole, stepSet } from './jump'

type Range = { min: number; max: number; step: number }

/** Пределы ползунков. Ключи совпадают с полями PhysicsConfig. */
const RANGES: { [G in keyof PhysicsConfig]: { [K in keyof PhysicsConfig[G]]: Range } } = {
  world: {
    gravity: { min: 1, max: 30, step: 0.1 },
  },
  ball: {
    radius: { min: 0.02, max: 0.15, step: 0.005 },
    density: { min: 100, max: 5000, step: 50 },
    linearDamping: { min: 0, max: 3, step: 0.01 },
    angularDamping: { min: 0, max: 3, step: 0.01 },
    rollingDecel: { min: 0, max: 5, step: 0.05 },
    friction: { min: 0, max: 2, step: 0.01 },
  },
  surface: {
    greenFriction: { min: 0, max: 2, step: 0.01 },
    greenRestitution: { min: 0, max: 1, step: 0.01 },
    wallFriction: { min: 0, max: 2, step: 0.01 },
    wallRestitution: { min: 0, max: 1, step: 0.01 },
    cornerRestitution: { min: 0, max: 1, step: 0.01 },
  },
  shot: {
    maxSpeed: { min: 1, max: 30, step: 0.1 },
    maxDrag: { min: 0.3, max: 5, step: 0.05 },
    minDrag: { min: 0, max: 0.5, step: 0.01 },
    curve: { min: 0.5, max: 4, step: 0.05 },
    grabRadius: { min: 0.1, max: 1.5, step: 0.05 },
  },
  stop: {
    speedThreshold: { min: 0, max: 0.5, step: 0.005 },
    steps: { min: 1, max: 120, step: 1 },
  },
  camera: {
    fov: { min: 20, max: 90, step: 1 },
    distance: { min: 0.5, max: 30, step: 0.1 },
    minDistance: { min: 0.3, max: 10, step: 0.1 },
    maxDistance: { min: 2, max: 50, step: 0.5 },
    pitch: { min: 0, max: 1.57, step: 0.01 },
    minPitch: { min: -0.5, max: 1.5, step: 0.01 },
    maxPitch: { min: 0, max: 1.57, step: 0.01 },
    dragSensitivity: { min: 0.001, max: 0.02, step: 0.0005 },
    keySpeed: { min: 0.2, max: 6, step: 0.1 },
    zoomStep: { min: 1.01, max: 1.5, step: 0.01 },
    followSharpness: { min: 0.5, max: 30, step: 0.5 },
    zoomSharpness: { min: 0.5, max: 30, step: 0.5 },
  },
}

const LABELS: Record<keyof PhysicsConfig, string> = {
  world: 'Мир',
  ball: 'Мяч',
  surface: 'Поверхности',
  shot: 'Удар',
  stop: 'Остановка',
  camera: 'Камера',
}

function schemaFor<G extends keyof PhysicsConfig>(group: G) {
  const defaults = DEFAULT_PHYSICS_CONFIG[group] as Record<string, number>
  const ranges = RANGES[group] as Record<string, Range>
  return Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => [key, { value, ...ranges[key] }]),
  )
}

/** Конфиг в виде TS-литерала: вставляется в DEFAULT_PHYSICS_CONFIG как есть. */
function formatConfig(value: unknown, indent = ''): string {
  if (typeof value === 'number') return String(Number(value.toFixed(4)))
  if (typeof value !== 'object' || value === null) return JSON.stringify(value)
  const inner = indent + '  '
  const lines = Object.entries(value).map(([k, v]) => `${inner}${k}: ${formatConfig(v, inner)},`)
  return `{\n${lines.join('\n')}\n${indent}}`
}

async function copyConfig() {
  const text = formatConfig(getPhysicsConfig())
  console.info(`physics-config:\n${text}`)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    window.prompt('Скопируйте конфиг', text.replace(/\s+/g, ' '))
  }
}

function GroupControls<G extends keyof PhysicsConfig>({ group }: { group: G }) {
  const values = useControls(LABELS[group], schemaFor(group), { collapsed: group === 'camera' })
  useEffect(() => {
    updatePhysicsConfig({ [group]: values } as Parameters<typeof updatePhysicsConfig>[0])
  }, [group, values])
  return null
}

/**
 * Быстрый переход между лунками (debug/jump.ts): список всех лунок и кнопки соседних. Клавиши:
 * ] и [ — лунка, Shift+] и Shift+[ — уровень.
 */
function JumpControls() {
  const [, set] = useControls(
    'Переход',
    () => {
      const { setIndex, levelIndex } = gameStore.getState()
      return {
        лунка: {
          options: holeOptions(),
          value: `${setIndex}:${levelIndex}`,
          onChange: (v: string, _path: string, ctx: { initial: boolean }) => {
            if (ctx.initial) return
            const [s, l] = v.split(':').map(Number)
            // Список следует за игрой (клавиши, меню): переход только на другую лунку.
            const g = gameStore.getState()
            if (s === g.setIndex && l === g.levelIndex) return
            jumpToHole(s!, l!)
          },
          transient: false,
        },
        '← лунка': button(() => stepHole(-1)),
        'лунка → ]': button(() => stepHole(1)),
        '← уровень': button(() => stepSet(-1)),
        'уровень → ⇧]': button(() => stepSet(1)),
      }
    },
    { collapsed: false },
  )
  useEffect(
    () =>
      gameStore.subscribe((g, prev) => {
        if (g.setIndex !== prev.setIndex || g.levelIndex !== prev.levelIndex)
          set({ лунка: `${g.setIndex}:${g.levelIndex}` })
      }),
    [set],
  )
  return null
}

interface DebugPanelProps {
  physicsDebug: boolean
  onPhysicsDebug: (value: boolean) => void
}

/** Leva-панель со всеми полями physics-config, переключатель debug-рендера Rapier и FPS (F-53, N-23). */
export default function DebugPanel({ physicsDebug, onPhysicsDebug }: DebugPanelProps) {
  useControls('Отладка', {
    коллайдеры: { value: physicsDebug, onChange: onPhysicsDebug },
    'скопировать конфиг': button(() => void copyConfig()),
  })
  return (
    <>
      <Leva
        collapsed
        titleBar={{ position: { x: 0, y: 64 } }}
        theme={{ sizes: { rootWidth: '360px', controlWidth: '150px' } }}
      />
      <Stats className="debug-stats" />
      <JumpControls />
      {(Object.keys(LABELS) as (keyof PhysicsConfig)[]).map((g) => (
        <GroupControls key={g} group={g} />
      ))}
    </>
  )
}
