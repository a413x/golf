/**
 * След мяча (F-73): drei Trail, видимость и ширина зависят от скорости мяча.
 * Скорость считается по смещению мяча между кадрами, так что след работает
 * и с телом Rapier, и с кинематическим мячом песочницы.
 *
 * Компонент ставится в корень сцены (не внутрь трансформированной группы):
 * он ведёт свой якорь в мировых координатах.
 */
import { Trail } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { Vector3, type Group, type Mesh, type Object3D } from 'three'
import { events as defaultBus, type Emitter, type GameEvents } from '../../events'
import { trailFactor } from './trail-logic'

export interface BallTrailProps {
  /** Мяч (меш или группа тела). */
  target: RefObject<Object3D | null>
  bus?: Emitter<GameEvents>
  color?: string
  /** Наибольшая ширина следа, в единицах drei Trail. */
  width?: number
  /** Длина следа в кадрах / 10. */
  length?: number
}

/** Скачок мяча дальше этого расстояния за кадр — телепорт или респаун: след прячется. */
const JUMP_DISTANCE = 1.5
/**
 * Сколько след скрыт после скачка, с: за это время его хвост целиком обновляется, и линии
 * через всю трассу не видно. Trail не пересоздаётся: при пересоздании drei освобождает материал,
 * three выбрасывает шейдерную программу и компилирует её заново при первом показе — удар
 * подлагивал.
 */
const HIDE_AFTER_JUMP = 0.7

export function BallTrail({
  target,
  bus = defaultBus,
  color = '#ffffff',
  width = 0.6,
  length = 3,
}: BallTrailProps) {
  const anchor = useRef<Group>(null)
  const line = useRef<Mesh>(null)
  const factor = useRef(0)
  const speed = useRef(0)
  const prev = useRef(new Vector3())
  const world = useRef(new Vector3())
  /** Сколько ещё секунд след скрыт после скачка мяча. */
  const hidden = useRef(HIDE_AFTER_JUMP)

  // Якорь сразу ставим на мяч, иначе Trail начнётся с хвоста из начала координат.
  useLayoutEffect(() => {
    const ball = target.current
    if (!ball || !anchor.current) return
    ball.getWorldPosition(prev.current)
    anchor.current.position.copy(prev.current)
    speed.current = 0
    factor.current = 0
  }, [target])

  useEffect(
    () =>
      bus.on('teleport', () => {
        hidden.current = HIDE_AFTER_JUMP
      }),
    [bus],
  )

  // Отрицательный приоритет: якорь обновляется раньше, чем Trail читает его позицию.
  useFrame((_, delta) => {
    const ball = target.current
    const a = anchor.current
    if (!ball || !a) return
    ball.getWorldPosition(world.current)
    const dist = world.current.distanceTo(prev.current)
    prev.current.copy(world.current)
    a.position.copy(world.current)
    if (dist > JUMP_DISTANCE) hidden.current = HIDE_AFTER_JUMP
    const mesh = line.current
    if (hidden.current > 0) {
      hidden.current -= delta
      speed.current = 0
      factor.current = 0
      if (mesh) (mesh.material as { opacity: number }).opacity = 0
      return
    }
    const dt = Math.max(delta, 1e-3)
    // Сглаживание скорости, чтобы след не мерцал от неровных кадров.
    speed.current += (dist / dt - speed.current) * Math.min(1, dt * 12)
    factor.current = trailFactor(speed.current)

    if (mesh) {
      const material = mesh.material as {
        opacity: number
        transparent: boolean
        depthWrite: boolean
      }
      material.transparent = true
      material.depthWrite = false
      // Не прячем через visible: след всегда рисуется (невидимый при opacity 0), и его шейдер
      // компилируется при загрузке лунки, а не на первом ударе.
      material.opacity = factor.current > 0.01 ? 0.75 * factor.current : 0
    }
  }, -1)

  return (
    <>
      <group ref={anchor} />
      <Trail
        ref={line as never}
        target={anchor as RefObject<Object3D>}
        color={color}
        width={width}
        length={length}
        decay={1}
        attenuation={(p) => p * p * factor.current}
      />
    </>
  )
}
