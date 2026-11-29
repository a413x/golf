/**
 * Свет, небо и фон сцены. Отдельный файл, чтобы визуал менялся независимо от игровой логики.
 * TODO(этап 6): локальный HDR, ContactShadows, градиент неба (architecture §9).
 */
export function SceneEnvironment() {
  return (
    <>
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
    </>
  )
}
