/**
 * Все числа физики, удара и камеры в одном месте (N-23). Чистый TS, без React/three.
 *
 * Масштаб: 1 единица = 1 м, гравитация земная. Мяч крупнее настоящего (r = 5 см против 2,1 см),
 * чтобы его было видно; окончательно масштаб подгоняем под Kenney на этапе 2.
 *
 * В dev-сборке и по `?debug` значения правятся через leva (src/debug/). Подобранные значения
 * копируются кнопкой «скопировать конфиг» и вставляются сюда, в DEFAULT_PHYSICS_CONFIG.
 */

export interface PhysicsConfig {
  world: {
    /** Ускорение свободного падения, м/с² (вниз). */
    gravity: number
  }
  ball: {
    radius: number
    /** Плотность, кг/м³. На ощущение не влияет: импульс считается как масса × скорость. */
    density: number
    /** Экспоненциальное затухание скорости Rapier: v *= 1 / (1 + dt * k). Даёт «хвост» качения. */
    linearDamping: number
    angularDamping: number
    /**
     * Постоянное замедление качения, м/с². Сопротивление качению, которого в Rapier нет:
     * без него мяч долго ползёт на остатке скорости. Действует только когда мяч касается пола.
     */
    rollingDecel: number
    /** Трение мяча. Комбинируется по минимуму: с полом и стенками работает их трение. */
    friction: number
  }
  surface: {
    /** Пол (`green`): высокое трение, низкая упругость. */
    greenFriction: number
    greenRestitution: number
    /** Стенки (`wall`): низкое трение, высокая упругость. */
    wallFriction: number
    wallRestitution: number
  }
  shot: {
    /** Скорость мяча при ударе максимальной силы, м/с. Импульс = масса × скорость. */
    maxSpeed: number
    /** Длина оттягивания, при которой сила максимальна, м (на плоскости мяча). */
    maxDrag: number
    /** Оттягивание короче этого — отмена удара (F-04), м. */
    minDrag: number
    /** Показатель кривой: power = clamp(drag / maxDrag) ^ curve. Больше 1 — точнее короткие удары. */
    curve: number
    /** Радиус захвата вокруг центра мяча для начала прицеливания, м. */
    grabRadius: number
  }
  stop: {
    /** Линейная скорость, ниже которой мяч считается почти стоящим, м/с. */
    speedThreshold: number
    /** Сколько шагов физики подряд скорость должна быть ниже порога. */
    steps: number
  }
  camera: {
    fov: number
    /** Стартовая дистанция и пределы зума (F-11), м. */
    distance: number
    minDistance: number
    maxDistance: number
    /** Наклон над горизонтом, рад. Нижний предел защищает от земли (F-12). */
    pitch: number
    minPitch: number
    maxPitch: number
    /** Вращение ПКМ-drag, рад на пиксель. */
    dragSensitivity: number
    /** Вращение клавишами, рад/с. */
    keySpeed: number
    /** Множитель дистанции за один «щелчок» колеса (deltaY = 100). */
    zoomStep: number
    /** Скорость следования цели за мячом, 1/с: чем больше, тем жёстче привязка. */
    followSharpness: number
    /** Сглаживание зума, 1/с. */
    zoomSharpness: number
  }
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  world: {
    gravity: 9.81,
  },
  ball: {
    radius: 0.05,
    density: 1000,
    linearDamping: 0.35,
    angularDamping: 0.35,
    rollingDecel: 0.6,
    friction: 1,
  },
  surface: {
    greenFriction: 0.2,
    greenRestitution: 0.05,
    wallFriction: 0.1,
    wallRestitution: 0.8,
  },
  shot: {
    maxSpeed: 25,
    maxDrag: 1.6,
    minDrag: 0.12,
    curve: 1.6,
    grabRadius: 0.45,
  },
  stop: {
    speedThreshold: 0.06,
    steps: 12,
  },
  camera: {
    fov: 50,
    distance: 4,
    minDistance: 1.2,
    maxDistance: 12,
    pitch: 0.7,
    minPitch: 0.12,
    maxPitch: 1.45,
    dragSensitivity: 0.006,
    keySpeed: 1.8,
    zoomStep: 1.12,
    followSharpness: 6,
    zoomSharpness: 10,
  },
}

/**
 * Запас «мягкой» CCD мяча, м: Rapier заранее ищет контакты на этом расстоянии, поэтому мяч
 * не пролетает сквозь бортик. Должен быть больше пути мяча за шаг на максимальной скорости.
 * Жёсткая CCD (`ccd`) с сеткой пола срезала отдельные шаги — мяч двигался рывками.
 */
export function softCcdPrediction(config: PhysicsConfig, dt = 1 / 60): number {
  return config.shot.maxSpeed * dt * 1.2
}

/** Сила удара 0..1 по длине оттягивания. */
export function shotPower(drag: number, shot: PhysicsConfig['shot']): number {
  const t = Math.min(Math.max(drag / shot.maxDrag, 0), 1)
  return Math.pow(t, shot.curve)
}

// --- Живой конфиг: leva меняет его без перезапуска, сцена читает каждый шаг. ---

let current: PhysicsConfig = structuredClone(DEFAULT_PHYSICS_CONFIG)
const listeners = new Set<() => void>()

/** Текущий конфиг. Объект неизменяемый: при правке заменяется целиком. */
export function getPhysicsConfig(): PhysicsConfig {
  return current
}

type Patch = { [K in keyof PhysicsConfig]?: Partial<PhysicsConfig[K]> }

export function updatePhysicsConfig(patch: Patch): void {
  const next = { ...current }
  let changed = false
  for (const key of Object.keys(patch) as (keyof PhysicsConfig)[]) {
    const group = patch[key]
    if (!group) continue
    const merged = { ...current[key], ...group }
    if (
      Object.entries(merged).some(([k, v]) => (current[key] as Record<string, unknown>)[k] !== v)
    ) {
      ;(next as Record<string, unknown>)[key] = merged
      changed = true
    }
  }
  if (!changed) return
  current = next
  listeners.forEach((l) => l())
}

export function subscribePhysicsConfig(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
