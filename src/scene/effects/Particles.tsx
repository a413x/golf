/**
 * Система частиц (F-71) на InstancedMesh с пулом: брызги воды, конфетти в лунке,
 * вспышка телепорта. Подписана на шину событий, правил игры не знает.
 */
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  Color,
  DoubleSide,
  Euler,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Object3D,
} from 'three'
import type { Vec3 } from '../../core/math'
import { events as defaultBus, type Emitter, type GameEvents } from '../../events'
import { ParticlePool } from './particle-pool'
import { CONFETTI, SPARKLE, SPLASH, type ParticleShape, type ShapedPreset } from './presets'

const CAPACITY: Record<ParticleShape, number> = { drop: 256, flake: 512, spark: 160 }
const SHAPES: readonly ParticleShape[] = ['drop', 'flake', 'spark']

export interface ParticlesProps {
  /** Мяч: конфетти вылетает из его позиции при `holed` (в событии нет координат). */
  ballRef?: RefObject<Object3D | null>
  bus?: Emitter<GameEvents>
}

export function Particles({ ballRef, bus = defaultBus }: ParticlesProps) {
  const pools = useMemo(
    () =>
      Object.fromEntries(SHAPES.map((s) => [s, new ParticlePool(CAPACITY[s])])) as Record<
        ParticleShape,
        ParticlePool
      >,
    [],
  )
  const meshes = useMemo(() => {
    const make = (shape: ParticleShape) => {
      const geometry =
        shape === 'flake'
          ? new PlaneGeometry(1, 0.6)
          : new IcosahedronGeometry(0.5, shape === 'drop' ? 1 : 0)
      const material =
        shape === 'spark'
          ? new MeshBasicMaterial({ toneMapped: false })
          : new MeshStandardMaterial({
              roughness: shape === 'drop' ? 0.15 : 0.6,
              metalness: 0,
              ...(shape === 'flake' ? { side: DoubleSide } : {}),
            })
      const mesh = new InstancedMesh(geometry, material, CAPACITY[shape])
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.castShadow = shape === 'flake'
      return mesh
    }
    return { drop: make('drop'), flake: make('flake'), spark: make('spark') }
  }, [])

  useEffect(
    () => () => {
      for (const s of SHAPES) {
        meshes[s].geometry.dispose()
        ;(meshes[s].material as MeshStandardMaterial).dispose()
        meshes[s].dispose()
      }
    },
    [meshes],
  )

  const ballPos = useRef(new Vector3())

  useEffect(() => {
    const emit = (preset: ShapedPreset, at: Vec3) => pools[preset.shape].emit(preset, at)
    const offs = [
      bus.on('water', ({ position }) => emit(SPLASH, position)),
      bus.on('holed', () => {
        const ball = ballRef?.current
        if (!ball) return
        ball.getWorldPosition(ballPos.current)
        const { x, y, z } = ballPos.current
        emit(CONFETTI, [x, y + 0.05, z])
      }),
      bus.on('teleport', ({ from, to }) => {
        emit(SPARKLE, from)
        emit(SPARKLE, to)
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [bus, pools, ballRef])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 20)
    for (const shape of SHAPES) {
      const pool = pools[shape]
      const mesh = meshes[shape]
      if (pool.count === 0 && mesh.count === 0) continue
      pool.update(dt)
      writeInstances(pool, mesh)
    }
  })

  return (
    <>
      {SHAPES.map((s) => (
        <primitive key={s} object={meshes[s]} />
      ))}
    </>
  )
}

const tmp = {
  m: new Matrix4(),
  q: new Quaternion(),
  e: new Euler(),
  p: new Vector3(),
  s: new Vector3(),
}

/** Переносит живые частицы пула в экземпляры InstancedMesh. */
function writeInstances(pool: ParticlePool, mesh: InstancedMesh) {
  for (let i = 0; i < pool.count; i++) {
    const i3 = i * 3
    tmp.p.fromArray(pool.position, i3)
    tmp.e.set(pool.rotation[i3] ?? 0, pool.rotation[i3 + 1] ?? 0, pool.rotation[i3 + 2] ?? 0)
    tmp.q.setFromEuler(tmp.e)
    const k = pool.scaleAt(i)
    tmp.s.set(k, k, k)
    mesh.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s))
    mesh.setColorAt(i, colorFrom(pool.color, i3))
  }
  mesh.count = pool.count
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

const scratchColor = new Color()
function colorFrom(arr: Float32Array, i3: number) {
  // Палитра пресетов задана в sRGB.
  return scratchColor.setRGB(arr[i3] ?? 1, arr[i3 + 1] ?? 1, arr[i3 + 2] ?? 1, SRGBColorSpace)
}
