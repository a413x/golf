import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from 'three'
import { getPhysicsConfig } from '../../core/physics-config'
import type { AimState } from './useShotInput'

const WEAK = new Color('#7ddc4a')
const MID = new Color('#ffd23f')
const STRONG = new Color('#ff4b3a')

/** Стрелка в направлении удара: длина и цвет показывают силу (F-02). Плюс «резинка» до курсора. */
export function AimIndicator({ aim }: { aim: AimState }) {
  const root = useRef<Group>(null)
  const arrow = useRef<Group>(null)
  const shaft = useRef<Mesh>(null)
  const head = useRef<Mesh>(null)
  const material = useRef<MeshBasicMaterial>(null)
  const headMaterial = useRef<MeshBasicMaterial>(null)
  const color = useMemo(() => new Color(), [])
  const band = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(6), 3))
    return g
  }, [])

  useFrame(() => {
    const g = root.current
    if (!g) return
    g.visible = aim.active
    if (!aim.active) return
    const { shot, ball } = getPhysicsConfig()

    // Индикатор лежит чуть выше пола, чтобы не мерцать с ним.
    g.position.set(aim.origin.x, aim.origin.y - ball.radius + 0.005, aim.origin.z)

    const tooWeak = aim.drag < shot.minDrag
    const length = ball.radius * 2 + 0.15 + aim.power * 1.6
    if (arrow.current && shaft.current && head.current) {
      arrow.current.visible = !tooWeak
      arrow.current.rotation.y = Math.atan2(aim.dir.x, aim.dir.z)
      shaft.current.scale.set(1, length, 1)
      shaft.current.position.z = length / 2
      head.current.position.z = length
    }
    if (material.current) {
      const t = aim.power
      if (t < 0.5) color.lerpColors(WEAK, MID, t * 2)
      else color.lerpColors(MID, STRONG, (t - 0.5) * 2)
      material.current.color.copy(color)
      headMaterial.current?.color.copy(color)
    }

    const pos = band.attributes.position as BufferAttribute
    pos.setXYZ(0, 0, 0, 0)
    pos.setXYZ(1, aim.pull.x - aim.origin.x, 0, aim.pull.z - aim.origin.z)
    pos.needsUpdate = true
  })

  return (
    <group ref={root} visible={false}>
      <group ref={arrow}>
        <mesh ref={shaft} rotation-x={-Math.PI / 2} renderOrder={10}>
          <planeGeometry args={[0.05, 1]} />
          <meshBasicMaterial ref={material} transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <mesh ref={head} rotation-x={-Math.PI / 2} renderOrder={10}>
          {/* Треугольник остриём вдоль +Z после поворота. */}
          <circleGeometry args={[0.1, 3, -Math.PI / 2]} />
          <meshBasicMaterial ref={headMaterial} transparent opacity={0.9} depthWrite={false} />
        </mesh>
      </group>
      <lineSegments geometry={band} renderOrder={10}>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.5} depthWrite={false} />
      </lineSegments>
    </group>
  )
}
