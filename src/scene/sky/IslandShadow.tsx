import { useEffect, useMemo } from 'react'
import { CanvasTexture } from 'three'
import type { Course } from '../../core/course'
import { PALETTE } from './palette'
import { GROUND_Y } from './Scenery'

/** Поле вокруг трассы, м: на нём растекается размытие. */
const MARGIN = 1.5
/** Пикселей текстуры на метр. */
const PX_PER_M = 24
/** Сигма размытия (CSS blur), м: заметный ореол примерно втрое шире. */
const BLUR_M = 0.3

/**
 * Мягкая тень «острова» трассы на земле внизу: силуэт клеток трассы, размытый в canvas.
 * Это замена `ContactShadows`: у тайлов Kenney нет нижних граней, и камера снизу их не видит.
 * Рисуется один раз на уровень, в кадре ничего не стоит.
 */
export function IslandShadow({ course }: { course: Course }) {
  const { texture, width, depth, cx, cz } = useMemo(() => {
    const { min, max } = course.bounds
    const width = max[0] - min[0] + MARGIN * 2
    const depth = max[2] - min[2] + MARGIN * 2
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(width * PX_PER_M)
    canvas.height = Math.ceil(depth * PX_PER_M)
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.filter = `blur(${BLUR_M * PX_PER_M}px)`
      ctx.fillStyle = '#fff'
      const x0 = min[0] - MARGIN
      const z0 = min[2] - MARGIN
      for (const t of course.tiles) {
        // Клетка 1×1 м с центром в position; чуть шире, чтобы стыки слились.
        const x = (t.position[0] - 0.55 - x0) * PX_PER_M
        const z = (t.position[2] - 0.55 - z0) * PX_PER_M
        ctx.fillRect(x, z, 1.1 * PX_PER_M, 1.1 * PX_PER_M)
      }
    }
    const texture = new CanvasTexture(canvas)
    return {
      texture,
      width,
      depth,
      cx: (min[0] + max[0]) / 2,
      cz: (min[2] + max[2]) / 2,
    }
  }, [course])

  useEffect(() => () => texture.dispose(), [texture])

  return (
    <mesh position={[cx, GROUND_Y + 0.03, cz]} rotation-x={-Math.PI / 2} renderOrder={1}>
      <planeGeometry args={[width, depth]} />
      <meshBasicMaterial
        color={PALETTE.shadow}
        alphaMap={texture}
        transparent
        opacity={0.3}
        depthWrite={false}
      />
    </mesh>
  )
}
