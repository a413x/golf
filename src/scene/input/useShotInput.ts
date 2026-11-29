import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import { getPhysicsConfig, shotPower } from '../../core/physics-config'
import { events } from '../../events'
import type { BallHandle } from '../ball-handle'

/** Данные прицела. Живут в ref-е и читаются индикатором в useFrame, не через store. */
export interface AimState {
  active: boolean
  /** Центр мяча в момент начала прицеливания. */
  origin: Vector3
  /** Точка оттягивания на горизонтальной плоскости мяча. */
  pull: Vector3
  /** Единичное направление удара (противоположно оттягиванию). */
  dir: Vector3
  /** Длина оттягивания, м. */
  drag: number
  /** Сила 0..1 после кривой. */
  power: number
}

export function createAimState(): AimState {
  return {
    active: false,
    origin: new Vector3(),
    pull: new Vector3(),
    dir: new Vector3(),
    drag: 0,
    power: 0,
  }
}

/**
 * Удар «потянул и отпустил» (F-01 – F-05): ЛКМ на мяче, оттягивание, отпускание — удар.
 * Отмена — Esc, ПКМ или оттягивание короче minDrag.
 */
export function useShotInput(ball: BallHandle, aim: AimState) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const tools = useMemo(
    () => ({
      raycaster: new Raycaster(),
      ndc: new Vector2(),
      plane: new Plane(),
      hit: new Vector3(),
    }),
    [],
  )

  useEffect(() => {
    const el = gl.domElement
    let pointerId: number | null = null

    /** Точка под курсором на горизонтальной плоскости высоты y. null — луч не пересекает. */
    const pointOnPlane = (e: PointerEvent, y: number): Vector3 | null => {
      const rect = el.getBoundingClientRect()
      tools.ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      )
      tools.raycaster.setFromCamera(tools.ndc, camera)
      tools.plane.set(new Vector3(0, 1, 0), -y)
      return tools.raycaster.ray.intersectPlane(tools.plane, tools.hit)
    }

    const update = (point: Vector3) => {
      aim.pull.copy(point)
      aim.dir.subVectors(aim.origin, point).setY(0)
      aim.drag = aim.dir.length()
      if (aim.drag > 1e-6) aim.dir.divideScalar(aim.drag)
      aim.power = shotPower(aim.drag, getPhysicsConfig().shot)
    }

    const cancel = () => {
      if (!aim.active) return
      // TODO(волна 3): cancelAim() в сторе.
      aim.active = false
      if (pointerId !== null && el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId)
      pointerId = null
    }

    const onDown = (e: PointerEvent) => {
      if (e.button === 2) {
        if (aim.active) cancel()
        return
      }
      if (e.button !== 0 || aim.active) return
      const body = ball.body.current
      if (!body || !ball.status.canShoot) return
      const p = body.translation()
      const point = pointOnPlane(e, p.y)
      if (!point) return
      if (Math.hypot(point.x - p.x, point.z - p.z) > getPhysicsConfig().shot.grabRadius) return
      // TODO(волна 3): beginAim() в сторе.
      aim.active = true
      aim.origin.set(p.x, p.y, p.z)
      update(point)
      pointerId = e.pointerId
      el.setPointerCapture(e.pointerId)
    }

    const onMove = (e: PointerEvent) => {
      if (!aim.active || e.pointerId !== pointerId) return
      const point = pointOnPlane(e, aim.origin.y)
      if (point) update(point)
    }

    const onUp = (e: PointerEvent) => {
      if (!aim.active || e.pointerId !== pointerId || e.button !== 0) return
      const body = ball.body.current
      const shot = getPhysicsConfig().shot
      if (!body || aim.drag < shot.minDrag || !ball.status.canShoot) {
        cancel()
        return
      }
      const speed = aim.power * shot.maxSpeed
      const m = body.mass()
      const impulse = { x: aim.dir.x * speed * m, y: 0, z: aim.dir.z * speed * m }
      body.applyImpulse(impulse, true)
      // TODO(волна 3): shoot([impulse.x, 0, impulse.z]) в сторе вместо локального флага.
      ball.status.canShoot = false
      events.emit('shot', { power: aim.power })
      cancel()
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    const onContextMenu = (e: Event) => e.preventDefault()

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', cancel)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', cancel)
    }
  }, [aim, ball, camera, gl, tools])
}
