import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { InstancedMesh, WebGLRenderTarget, type Object3D } from 'three'
import { DEBUG_ENABLED } from '../debug/flag'

/**
 * Прогрев шейдеров. Стрелка прицела, след мяча и частицы до первого удара скрыты, и three.js
 * компилировал их шейдеры — в том числе варианты для карты теней — прямо в момент удара:
 * первый удар подлагивал. После загрузки лунки на один кадр делаем скрытые объекты видимыми
 * (пустые InstancedMesh — с одним экземпляром) и:
 * - `compile()` — экранные варианты шейдеров (с тон-маппингом и sRGB, как в обычном кадре);
 * - кадр во внеэкранную цель 1×1 — шейдеры карты теней, их `compile()` не собирает.
 *   Экранные варианты так не получить: для внеэкранной цели three собирает другие.
 * На экране ничего не появляется.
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
      const target = new WebGLRenderTarget(1, 1)
      const previous = gl.getRenderTarget()
      const shadowUpdate = gl.shadowMap.needsUpdate
      gl.shadowMap.needsUpdate = true
      gl.setRenderTarget(target)
      gl.render(scene, camera)
      gl.setRenderTarget(previous)
      gl.shadowMap.needsUpdate = shadowUpdate
      target.dispose()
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
