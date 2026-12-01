import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { DoubleSide, PlaneGeometry, type BufferAttribute, type Mesh } from 'three'
import type { LevelTheme } from '../core/level-schema'
import type { Vec3 } from '../core/math'
import { useLevelTheme } from './theme'

/** Радиус круга лунки: чуть больше визуальной лунки Kenney (0,067), чтобы закрыть её многоугольник. */
const HOLE_RADIUS = 0.07
const POLE = { height: 0.85, radius: 0.012 }
const CLOTH = { width: 0.28, height: 0.18, segments: 10, wave: 0.025 }
/** Цвет полотнища по теме: парк — красный, город — серый, Египет — жёлтый. */
const CLOTH_COLOR: Record<LevelTheme, string> = {
  park: '#ef4b3c',
  city: '#8a9099',
  egypt: '#f2c230',
}

/**
 * Круглая лунка поверх модели Kenney: у модели в ободе всего 12 вершин, лунка выглядела
 * многоугольником. Тёмный круг на 64 сегмента чуть выше пола закрывает её; polygonOffset
 * убирает мерцание с полом.
 */
function HoleRim() {
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.0006} renderOrder={1}>
      <circleGeometry args={[HOLE_RADIUS, 64]} />
      <meshBasicMaterial
        color="#14201a"
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  )
}

/** Флажок: тонкий шест и полотнище, которое слегка колышется. Вместо модели Kenney с толстым шестом. */
function Flag() {
  const cloth = useRef<Mesh>(null)
  const theme = useLevelTheme()
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(CLOTH.width, CLOTH.height, CLOTH.segments, 1)
    // Полотнище крепится левым краем к шесту.
    g.translate(CLOTH.width / 2, 0, 0)
    return g
  }, [])
  const base = useMemo(() => Float32Array.from(geometry.attributes.position!.array), [geometry])

  useFrame(({ clock }) => {
    const pos = cloth.current?.geometry.attributes.position as BufferAttribute | undefined
    if (!pos) return
    const t = clock.elapsedTime
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3]!
      // Волна сильнее к свободному краю, у шеста полотнище неподвижно.
      const k = x / CLOTH.width
      pos.setZ(i, Math.sin(x * 22 - t * 4) * CLOTH.wave * k)
    }
    pos.needsUpdate = true
    cloth.current!.geometry.computeVertexNormals()
  })

  return (
    <group>
      <mesh position-y={POLE.height / 2} castShadow>
        <cylinderGeometry args={[POLE.radius, POLE.radius, POLE.height, 12]} />
        <meshStandardMaterial color="#f2f0ea" roughness={0.5} />
      </mesh>
      <mesh
        ref={cloth}
        geometry={geometry}
        position={[POLE.radius, POLE.height - CLOTH.height / 2 - 0.01, 0]}
        castShadow
      >
        <meshStandardMaterial color={CLOTH_COLOR[theme]} roughness={0.7} side={DoubleSide} />
      </mesh>
    </group>
  )
}

/** Лунка и флажок над ней. position — центр лунки на поверхности пола. */
export function HoleDecor({ position }: { position: Vec3 }) {
  return (
    <group position={[...position]}>
      <HoleRim />
      <Flag />
    </group>
  )
}
