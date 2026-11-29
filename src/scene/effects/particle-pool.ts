/**
 * Пул частиц без three: хранит живые частицы в плоских массивах и обновляет их.
 * Живые частицы всегда лежат в начале массивов (удаление обменом с последней),
 * поэтому рендер просто рисует первые `count` экземпляров InstancedMesh.
 */
import type { Vec3 } from '../../core/math'

export type Range = readonly [min: number, max: number]

export interface ParticlePreset {
  count: number
  /** Разброс точки рождения вокруг центра, метры. */
  spread: number
  /** Скорость вверх и вбок (радиально), м/с. */
  up: Range
  radial: Range
  /** Ускорение по Y, м/с² (отрицательное — падает). */
  gravity: number
  /** Сопротивление воздуха, 1/с. */
  drag: number
  life: Range
  size: Range
  /** Скорость вращения, рад/с (для плоских частиц). */
  spin: Range
  /** Палитра в виде 0xRRGGBB. */
  colors: readonly number[]
  /** Частица не опускается ниже центра рождения минус floor (простейший «пол»); undefined — без пола. */
  floor?: number
}

export class ParticlePool {
  readonly capacity: number
  count = 0
  readonly position: Float32Array
  readonly velocity: Float32Array
  readonly rotation: Float32Array
  readonly angular: Float32Array
  readonly color: Float32Array
  readonly age: Float32Array
  readonly life: Float32Array
  readonly size: Float32Array
  readonly gravity: Float32Array
  readonly drag: Float32Array
  readonly floorY: Float32Array

  private readonly random: () => number

  constructor(capacity: number, random: () => number = Math.random) {
    this.capacity = capacity
    this.random = random
    this.position = new Float32Array(capacity * 3)
    this.velocity = new Float32Array(capacity * 3)
    this.rotation = new Float32Array(capacity * 3)
    this.angular = new Float32Array(capacity * 3)
    this.color = new Float32Array(capacity * 3)
    this.age = new Float32Array(capacity)
    this.life = new Float32Array(capacity)
    this.size = new Float32Array(capacity)
    this.gravity = new Float32Array(capacity)
    this.drag = new Float32Array(capacity)
    this.floorY = new Float32Array(capacity)
  }

  private between([min, max]: Range): number {
    return min + (max - min) * this.random()
  }

  /** Выпустить частицы пресета. Если пул полон, лишние не рождаются. Возвращает число рождённых. */
  emit(preset: ParticlePreset, at: Vec3): number {
    const n = Math.min(preset.count, this.capacity - this.count)
    for (let k = 0; k < n; k++) {
      const i = this.count++
      const i3 = i * 3
      const a = this.random() * Math.PI * 2
      const r = preset.spread * Math.sqrt(this.random())
      this.position[i3] = at[0] + Math.cos(a) * r
      this.position[i3 + 1] = at[1]
      this.position[i3 + 2] = at[2] + Math.sin(a) * r
      const radial = this.between(preset.radial)
      this.velocity[i3] = Math.cos(a) * radial
      this.velocity[i3 + 1] = this.between(preset.up)
      this.velocity[i3 + 2] = Math.sin(a) * radial
      for (let j = 0; j < 3; j++) {
        this.rotation[i3 + j] = this.random() * Math.PI * 2
        this.angular[i3 + j] = this.between(preset.spin) * (this.random() < 0.5 ? -1 : 1)
      }
      const hex = preset.colors[Math.floor(this.random() * preset.colors.length)] ?? 0xffffff
      this.color[i3] = ((hex >> 16) & 255) / 255
      this.color[i3 + 1] = ((hex >> 8) & 255) / 255
      this.color[i3 + 2] = (hex & 255) / 255
      this.age[i] = 0
      this.life[i] = this.between(preset.life)
      this.size[i] = this.between(preset.size)
      this.gravity[i] = preset.gravity
      this.drag[i] = preset.drag
      this.floorY[i] = preset.floor === undefined ? -Infinity : at[1] - preset.floor
    }
    return n
  }

  update(dt: number) {
    let i = 0
    while (i < this.count) {
      this.age[i] = (this.age[i] ?? 0) + dt
      if ((this.age[i] ?? 0) >= (this.life[i] ?? 0)) {
        this.kill(i)
        continue
      }
      const i3 = i * 3
      const damp = Math.exp(-(this.drag[i] ?? 0) * dt)
      const p = this.position
      const v = this.velocity
      v[i3] = (v[i3] ?? 0) * damp
      v[i3 + 1] = ((v[i3 + 1] ?? 0) + (this.gravity[i] ?? 0) * dt) * damp
      v[i3 + 2] = (v[i3 + 2] ?? 0) * damp
      for (let j = 0; j < 3; j++) {
        p[i3 + j] = (p[i3 + j] ?? 0) + (v[i3 + j] ?? 0) * dt
        this.rotation[i3 + j] = (this.rotation[i3 + j] ?? 0) + (this.angular[i3 + j] ?? 0) * dt
      }
      const floor = this.floorY[i] ?? -Infinity
      if ((p[i3 + 1] ?? 0) < floor) {
        p[i3 + 1] = floor
        v[i3] = 0
        v[i3 + 1] = 0
        v[i3 + 2] = 0
        this.angular[i3] = 0
        this.angular[i3 + 1] = 0
        this.angular[i3 + 2] = 0
      }
      i++
    }
  }

  /** Множитель размера частицы: быстро вырастает и сжимается в последние 30% жизни. */
  scaleAt(i: number): number {
    const age = this.age[i] ?? 0
    const life = this.life[i] ?? 1
    const grow = Math.min(1, age / 0.05)
    const shrink = Math.min(1, (life - age) / (life * 0.3))
    return (this.size[i] ?? 0) * grow * shrink
  }

  clear() {
    this.count = 0
  }

  private kill(i: number) {
    const last = --this.count
    if (i === last) return
    const copy3 = (a: Float32Array) => a.copyWithin(i * 3, last * 3, last * 3 + 3)
    const copy1 = (a: Float32Array) => (a[i] = a[last] ?? 0)
    copy3(this.position)
    copy3(this.velocity)
    copy3(this.rotation)
    copy3(this.angular)
    copy3(this.color)
    copy1(this.age)
    copy1(this.life)
    copy1(this.size)
    copy1(this.gravity)
    copy1(this.drag)
    copy1(this.floorY)
  }
}
