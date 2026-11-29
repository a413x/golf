import { Canvas } from '@react-three/fiber'
import { CuboidCollider, Physics, RigidBody } from '@react-three/rapier'

/** Заглушка этапа 0: куб падает на пол. Проверяет, что рендер и физика работают. */
export function Game() {
  return (
    <Canvas shadows camera={{ position: [4, 4, 6], fov: 50 }}>
      <ambientLight intensity={0.6} />
      <directionalLight position={[5, 8, 3]} intensity={1.5} castShadow />
      <Physics timeStep={1 / 60} interpolate>
        <RigidBody position={[0, 3, 0]} rotation={[0.4, 0.2, 0.3]} colliders="cuboid">
          <mesh castShadow>
            <boxGeometry />
            <meshStandardMaterial color="#f2b134" />
          </mesh>
        </RigidBody>
        <RigidBody type="fixed">
          <CuboidCollider args={[5, 0.1, 5]} position={[0, -0.1, 0]} />
          <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[10, 10]} />
            <meshStandardMaterial color="#5cb85c" />
          </mesh>
        </RigidBody>
      </Physics>
    </Canvas>
  )
}
