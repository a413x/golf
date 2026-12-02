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

/**
 * Проходы стрелки: сначала сквозной (поверх всего, бледный), затем обычный (яркий там, где стрелку
 * ничто не закрывает).
 */
/** Радиус наконечника (треугольник, вписанный в круг) и его основание позади центра. */
const HEAD_R = 0.1
const HEAD_BACK = HEAD_R * Math.cos(Math.PI / 3)

const PASSES = [
  { depthTest: false, opacity: 0.4, renderOrder: 10 },
  { depthTest: true, opacity: 0.9, renderOrder: 11 },
] as const

/** Стрелка в направлении удара: длина и цвет показывают силу (F-02). Плюс «резинка» до курсора. */
export function AimIndicator({ aim }: { aim: AimState }) {
  const root = useRef<Group>(null)
  const arrow = useRef<Group>(null)
  // Стрелка рисуется дважды: обычная и «сквозная» (без проверки глубины, бледнее) — часть стрелки,
  // закрытая холмом, препятствием или бортиком рядом с мячом, видна сквозь них.
  const shafts = useRef<(Mesh | null)[]>([])
  const heads = useRef<(Mesh | null)[]>([])
  const materials = useRef<(MeshBasicMaterial | null)[]>([])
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
    if (arrow.current) {
      arrow.current.visible = !tooWeak
      arrow.current.rotation.y = Math.atan2(aim.dir.x, aim.dir.z)
    }
    // Палочка кончается ровно у основания наконечника: части не перекрываются, и полупрозрачная
    // стрелка однородна (на тёмном фоне палочка просвечивала сквозь наконечник).
    const shaftLength = length - HEAD_BACK
    for (const shaft of shafts.current) {
      shaft?.scale.set(1, shaftLength, 1)
      shaft?.position.setZ(shaftLength / 2)
    }
    for (const head of heads.current) head?.position.setZ(length)
    const t = aim.power
    if (t < 0.5) color.lerpColors(WEAK, MID, t * 2)
    else color.lerpColors(MID, STRONG, (t - 0.5) * 2)
    for (const m of materials.current) m?.color.copy(color)

    const pos = band.attributes.position as BufferAttribute
    pos.setXYZ(0, 0, 0, 0)
    pos.setXYZ(1, aim.pull.x - aim.origin.x, 0, aim.pull.z - aim.origin.z)
    pos.needsUpdate = true
  })

  return (
    <group ref={root} visible={false}>
      <group ref={arrow}>
        {PASSES.map((pass, i) => (
          <group key={i}>
            <mesh
              ref={(m) => void (shafts.current[i] = m)}
              rotation-x={-Math.PI / 2}
              renderOrder={pass.renderOrder}
            >
              <planeGeometry args={[0.05, 1]} />
              <meshBasicMaterial
                ref={(m) => void (materials.current[i * 2] = m)}
                transparent
                opacity={pass.opacity}
                depthTest={pass.depthTest}
                depthWrite={false}
              />
            </mesh>
            <mesh
              ref={(m) => void (heads.current[i] = m)}
              rotation-x={-Math.PI / 2}
              renderOrder={pass.renderOrder}
            >
              {/* Треугольник остриём вдоль +Z после поворота. */}
              <circleGeometry args={[HEAD_R, 3, -Math.PI / 2]} />
              <meshBasicMaterial
                ref={(m) => void (materials.current[i * 2 + 1] = m)}
                transparent
                opacity={pass.opacity}
                depthTest={pass.depthTest}
                depthWrite={false}
              />
            </mesh>
          </group>
        ))}
      </group>
      <lineSegments geometry={band} renderOrder={11}>
        <lineBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.5}
          depthTest={false}
          depthWrite={false}
        />
      </lineSegments>
    </group>
  )
}
