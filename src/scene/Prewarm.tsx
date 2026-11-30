import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { InstancedMesh, Vector4, type Object3D } from 'three'
import { DEBUG_ENABLED } from '../debug/flag'

/**
 * Прогрев шейдеров. Стрелка прицела, след мяча и частицы до первого удара скрыты, и шейдеры
 * для них впервые рисовались в момент удара — первый удар подлагивал. `compile()` здесь мало:
 * он только связывает программы, а драйвер видеокарты компилирует шейдер по-настоящему при первой
 * отрисовке (замер на AMD: кадр первого удара 50–67 мс против 15–18 мс у второго).
 *
 * Поэтому после загрузки лунки на один кадр делаем скрытые объекты видимыми (пустые InstancedMesh —
 * с одним экземпляром) и рисуем настоящий экранный кадр, обрезанный scissor до одного пикселя:
 * компилируются ровно экранные варианты шейдеров и шейдеры карты теней, а пиксель перерисует
 * следующий кадр. Во внеэкранную цель рисовать нельзя: для неё three берёт другие варианты.
 */
export function Prewarm({ token }: { token: unknown }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)

  useEffect(() => {
    // Отладка: рендерер и сцена в консоли (`__golfGl.info.programs` — скомпилированные шейдеры).
    if (DEBUG_ENABLED) Object.assign(window, { __golfGl: gl, __golfScene: scene })
    let cancelled = false
    // Кадр спустя: модели уровня, мяч на старте и эффекты уже в сцене.
    const id = requestAnimationFrame(() => {
      if (cancelled) return
      const hidden: Object3D[] = []
      const empty: InstancedMesh[] = []
      scene.traverse((o) => {
        if (!o.visible) {
          hidden.push(o)
          o.visible = true
        }
        if (o instanceof InstancedMesh && o.count === 0) {
          empty.push(o)
          o.count = 1
        }
      })
      gl.compile(scene, camera)
      const scissor = new Vector4()
      gl.getScissor(scissor)
      const scissorTest = gl.getScissorTest()
      const shadowUpdate = gl.shadowMap.needsUpdate
      gl.shadowMap.needsUpdate = true
      gl.setScissor(0, 0, 1, 1)
      gl.setScissorTest(true)
      gl.render(scene, camera)
      gl.setScissor(scissor)
      gl.setScissorTest(scissorTest)
      gl.shadowMap.needsUpdate = shadowUpdate
      hidden.forEach((o) => (o.visible = false))
      empty.forEach((o) => (o.count = 0))
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(id)
    }
  }, [gl, scene, camera, token])

  return null
}
