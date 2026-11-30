import { PerspectiveCamera } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Vector3, type PerspectiveCamera as ThreePerspectiveCamera } from 'three'
import { getPhysicsConfig } from '../../core/physics-config'
import type { BallHandle } from '../ball-handle'
import { getShakeOffset } from '../effects/camera-shake'
import { usePhysicsConfig } from '../usePhysicsConfig'

const ROTATE_LEFT = new Set(['ArrowLeft', 'KeyA'])
const ROTATE_RIGHT = new Set(['ArrowRight', 'KeyD'])
const TILT_UP = new Set(['ArrowUp'])
const TILT_DOWN = new Set(['ArrowDown'])

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
/** Коэффициент сглаживания, не зависящий от частоты кадров. */
const damp = (sharpness: number, dt: number) => 1 - Math.exp(-sharpness * dt)

/**
 * Камера на сферических координатах (yaw, pitch, distance) вокруг цели, без OrbitControls (F-10, F-11).
 * ЛКМ не трогает: он целиком принадлежит прицеливанию.
 */
/** Обзор трассы сверху (F-13): центр уровня и радиус, в который он должен поместиться. */
export interface CourseOverview {
  center: readonly [number, number, number]
  radius: number
}

const OVERVIEW_KEY = 'Space'
/** Наклон камеры в режиме обзора, рад: почти сверху. */
const OVERVIEW_PITCH = 1.25
/** Скорость перехода в обзор и обратно, 1/с. */
const OVERVIEW_SHARPNESS = 5

export function FollowCamera({
  ball,
  initialYaw = 0,
  overview,
}: {
  ball: BallHandle
  initialYaw?: number
  overview?: CourseOverview
}) {
  const config = usePhysicsConfig()
  const camRef = useRef<ThreePerspectiveCamera>(null)
  const gl = useThree((s) => s.gl)
  const state = useMemo(() => {
    const c = getPhysicsConfig().camera
    return {
      yaw: initialYaw,
      pitch: c.pitch,
      distance: c.distance,
      targetDistance: c.distance,
      target: new Vector3(),
      ballPos: new Vector3(),
      initialized: false,
      keys: new Set<string>(),
      /** 0 — камера у мяча, 1 — обзор трассы. */
      overviewBlend: 0,
      center: new Vector3(),
      viewTarget: new Vector3(),
    }
  }, [initialYaw])

  useEffect(() => {
    const el = gl.domElement
    let rotatingId: number | null = null
    let lastX = 0
    let lastY = 0

    const onDown = (e: PointerEvent) => {
      // ПКМ при зажатой ЛКМ отменяет удар, а не вращает камеру.
      if (e.button !== 2 || e.buttons & 1) return
      rotatingId = e.pointerId
      lastX = e.clientX
      lastY = e.clientY
      el.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== rotatingId) return
      const c = getPhysicsConfig().camera
      state.yaw -= (e.clientX - lastX) * c.dragSensitivity
      state.pitch = clamp(
        state.pitch + (e.clientY - lastY) * c.dragSensitivity,
        c.minPitch,
        c.maxPitch,
      )
      lastX = e.clientX
      lastY = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== rotatingId || e.button !== 2) return
      rotatingId = null
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = getPhysicsConfig().camera
      const notches = e.deltaY / 100
      state.targetDistance = clamp(
        state.targetDistance * Math.pow(c.zoomStep, notches),
        c.minDistance,
        c.maxDistance,
      )
    }
    // Пробел не должен нажимать кнопку интерфейса, на которой остался фокус.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === OVERVIEW_KEY) e.preventDefault()
      state.keys.add(e.code)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === OVERVIEW_KEY) e.preventDefault()
      state.keys.delete(e.code)
    }
    const onBlur = () => state.keys.clear()

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [gl, state])

  useFrame((_, rawDt) => {
    const cam = camRef.current
    const mesh = ball.mesh.current
    if (!cam || !mesh) return
    // После сворачивания вкладки dt бывает огромным: не даём камере «прыгнуть».
    const dt = Math.min(rawDt, 0.1)
    const c = getPhysicsConfig().camera

    let yawInput = 0
    let pitchInput = 0
    for (const k of state.keys) {
      if (ROTATE_LEFT.has(k)) yawInput += 1
      if (ROTATE_RIGHT.has(k)) yawInput -= 1
      if (TILT_UP.has(k)) pitchInput += 1
      if (TILT_DOWN.has(k)) pitchInput -= 1
    }
    state.yaw += yawInput * c.keySpeed * dt
    state.pitch = clamp(state.pitch + pitchInput * c.keySpeed * dt, c.minPitch, c.maxPitch)
    state.targetDistance = clamp(state.targetDistance, c.minDistance, c.maxDistance)
    state.distance += (state.targetDistance - state.distance) * damp(c.zoomSharpness, dt)

    // Цель следует за интерполированной позицией мяча с демпфированием.
    mesh.getWorldPosition(state.ballPos)
    if (!state.initialized) {
      state.target.copy(state.ballPos)
      state.initialized = true
    } else {
      state.target.lerp(state.ballPos, damp(c.followSharpness, dt))
    }

    // Обзор трассы: плавно смешиваем цель, дистанцию и наклон с видом сверху на центр уровня.
    const wantOverview = overview && state.keys.has(OVERVIEW_KEY) ? 1 : 0
    state.overviewBlend += (wantOverview - state.overviewBlend) * damp(OVERVIEW_SHARPNESS, dt)
    const k = state.overviewBlend
    let distance = state.distance
    let pitch = state.pitch
    state.viewTarget.copy(state.target)
    if (overview && k > 1e-3) {
      state.center.set(...overview.center)
      const fit = overview.radius / Math.tan(((cam.fov / 2) * Math.PI) / 180)
      state.viewTarget.lerp(state.center, k)
      distance += (fit * 1.1 - distance) * k
      pitch += (OVERVIEW_PITCH - pitch) * k
    }

    const horizontal = Math.cos(pitch) * distance
    cam.position.set(
      state.viewTarget.x + Math.sin(state.yaw) * horizontal,
      state.viewTarget.y + Math.sin(pitch) * distance,
      state.viewTarget.z + Math.cos(state.yaw) * horizontal,
    )
    // Тряска — после расчёта орбиты, чтобы не копилась в yaw/pitch (F-72).
    cam.lookAt(state.viewTarget)
    const [sx, sy, sz] = getShakeOffset()
    cam.position.x += sx
    cam.position.y += sy
    cam.position.z += sz
  })

  return (
    <PerspectiveCamera ref={camRef} makeDefault fov={config.camera.fov} near={0.05} far={200} />
  )
}
