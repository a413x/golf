/**
 * Препятствия на настоящем Rapier в node: уровень 03-windmill собирается из тех же каталогов,
 * что и в игре, подвижные части — kinematic-тела, которые ведёт obstaclePose (как Obstacle.tsx).
 * Проверяем F-31: мяч отскакивает, не проваливается сквозь пол и препятствия, не застревает,
 * а препятствие то пропускает мяч, то отбивает его — в зависимости от момента удара.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { Euler, Quaternion } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { rollingResistanceFactor, StopDetector } from '../../core/ball-motion'
import type { ColliderDef, SurfaceMaterial } from '../../core/colliders'
import { buildCourse, cellCenter, degToRad, FLOOR_TOP } from '../../core/course'
import { ElementSchema, LevelSchema, type Level } from '../../core/level-schema'
import { levelFiles } from '../../core/levels'
import { axisAngle, obstaclePose } from '../../core/obstacle-motion'
import { DEFAULT_PHYSICS_CONFIG as C } from '../../core/physics-config'
import { createBallCcd } from '../ball-ccd'
import { TILE_CATALOG } from '../tiles/catalog'
import { OBSTACLE_CATALOG } from './obstacles-catalog'

const DT = 1 / 60
const R = C.ball.radius

beforeAll(async () => {
  await RAPIER.init()
})

function loadLevel(id: string): Level {
  const file = levelFiles.find(([path]) => path.includes(id))
  if (!file) throw new Error(`нет уровня ${id}`)
  return LevelSchema.parse(file[1])
}

function surface(desc: RAPIER.ColliderDesc, material: SurfaceMaterial = 'green') {
  const wall = material === 'wall'
  return desc
    .setFriction(wall ? C.surface.wallFriction : C.surface.greenFriction)
    .setRestitution(wall ? C.surface.wallRestitution : C.surface.greenRestitution)
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average)
}

function addCollider(
  world: RAPIER.World,
  body: RAPIER.RigidBody,
  def: ColliderDef,
  fallback?: SurfaceMaterial,
) {
  const material = def.material ?? fallback
  if (def.shape === 'cylinder') {
    const d = RAPIER.ColliderDesc.cylinder(def.height / 2, def.radius).setTranslation(
      ...def.position,
    )
    return world.createCollider(surface(d, material), body)
  }
  const d = RAPIER.ColliderDesc.cuboid(
    def.size[0] / 2,
    def.size[1] / 2,
    def.size[2] / 2,
  ).setTranslation(...def.position)
  if (def.rotation) {
    const q = new Quaternion().setFromEuler(new Euler(...def.rotation, 'XYZ'))
    d.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
  }
  return world.createCollider(surface(d, material), body)
}

const yawQuat = (yaw: number) => {
  const [x, y, z, w] = axisAngle('y', yaw)
  return { x, y, z, w }
}

/** Мир уровня: трасса, неподвижные части препятствий, kinematic-тела и мяч. */
function makeLevelWorld(level: Level) {
  const course = buildCourse(level, TILE_CATALOG, R)
  const world = new RAPIER.World({ x: 0, y: -C.world.gravity, z: 0 })
  world.timestep = DT

  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  for (const f of course.floors) addCollider(world, fixed, f)
  world.createCollider(
    surface(
      RAPIER.ColliderDesc.trimesh(
        new Float32Array(course.floorMesh.vertices),
        new Uint32Array(course.floorMesh.indices),
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
      ),
    ),
    fixed,
  )
  for (const h of course.holes) for (const c of h.colliders) addCollider(world, fixed, c)
  for (const t of course.tiles) {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(...t.position)
        .setRotation(yawQuat(t.yaw)),
    )
    for (const c of t.colliders) addCollider(world, body, c)
  }

  const movers: { body: RAPIER.RigidBody; colliders: RAPIER.Collider[]; drive(t: number): void }[] =
    []
  for (const element of level.elements) {
    if (element.kind !== 'obstacle') continue
    const def = OBSTACLE_CATALOG[element.model]!
    if (def.base) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(...cellCenter(element.cell))
          .setRotation(yawQuat(degToRad(element.rot))),
      )
      for (const c of def.base.colliders) addCollider(world, body, c, 'wall')
    }
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    const colliders = def.moving.colliders.map((c) => addCollider(world, body, c, 'wall'))
    const drive = (t: number) => {
      const pose = obstaclePose(element, def.moving.pivot, t)
      const [x, y, z] = pose.position
      const [qx, qy, qz, qw] = pose.rotation
      body.setNextKinematicTranslation({ x, y, z })
      body.setNextKinematicRotation({ x: qx, y: qy, z: qz, w: qw })
    }
    const p0 = obstaclePose(element, def.moving.pivot, 0)
    body.setTranslation({ x: p0.position[0], y: p0.position[1], z: p0.position[2] }, true)
    const [qx, qy, qz, qw] = p0.rotation
    body.setRotation({ x: qx, y: qy, z: qz, w: qw }, true)
    movers.push({ body, colliders, drive })
  }

  const ball = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(...course.start)
      .setLinearDamping(C.ball.linearDamping)
      .setAngularDamping(C.ball.angularDamping)
      .setCanSleep(false),
  )
  const ballCollider = world.createCollider(
    RAPIER.ColliderDesc.ball(R)
      .setDensity(C.ball.density)
      .setFriction(C.ball.friction)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max),
    ball,
  )

  let time = 0
  const ccd = createBallCcd(RAPIER, R)
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  /** Шаг как в игре: часы уровня, позы препятствий, сопротивление качению (Ball.tsx). */
  const step = () => {
    time += DT
    for (const m of movers) m.drive(time)
    ccd.update(world, ball, DT)
    const v = ball.linvel()
    ray.origin = ball.translation()
    if (world.castRay(ray, R + 0.02, true, undefined, undefined, undefined, ball)) {
      const k = rollingResistanceFactor(v, C.ball.rollingDecel, DT)
      ball.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true)
      const w = ball.angvel()
      ball.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true)
    }
    world.step()
  }

  /** Насколько мяч зашёл внутрь подвижных коллайдеров (0 — не зашёл или касается). */
  const penetration = () => {
    let worst = 0
    for (const m of movers) {
      for (const c of m.colliders) {
        const d = c.contactCollider(ballCollider, 0)
        if (d && d.distance < worst) worst = d.distance
      }
    }
    return -worst
  }

  return { world, course, ball, step, penetration, time: () => time }
}

interface Shot {
  /** Сколько секунд времени уровня ждать перед ударом. */
  wait: number
  from: readonly [x: number, z: number]
  speed: number
}

function play(level: Level, shot: Shot) {
  const w = makeLevelWorld(level)
  const steps = Math.round(shot.wait / DT)
  const [x, z] = shot.from
  for (let i = 0; i < steps; i++) {
    w.ball.setTranslation({ x, y: FLOOR_TOP + R, z }, true)
    w.ball.setLinvel({ x: 0, y: 0, z: 0 }, true)
    w.step()
  }
  w.ball.setTranslation({ x, y: FLOOR_TOP + R, z }, true)
  w.ball.setLinvel({ x: 0, y: 0, z: shot.speed }, true)
  const detector = new StopDetector()
  let minY = Infinity
  let maxPenetration = 0
  let maxAbsX = 0
  let reversed = false
  for (let i = 0; i < 60 * 15; i++) {
    w.step()
    const p = w.ball.translation()
    minY = Math.min(minY, p.y)
    maxAbsX = Math.max(maxAbsX, Math.abs(p.x))
    maxPenetration = Math.max(maxPenetration, w.penetration())
    if (w.ball.linvel().z < -0.3) reversed = true
    if (detector.step(w.ball.linvel(), C.stop.speedThreshold, C.stop.steps)) {
      return { stopped: true, z: p.z, y: p.y, minY, maxAbsX, maxPenetration, reversed }
    }
  }
  const p = w.ball.translation()
  return { stopped: false, z: p.z, y: p.y, minY, maxAbsX, maxPenetration, reversed }
}

/**
 * Допуски. Kinematic-тело при контакте на шаг-другой вдавливает мяч в себя или в пол на 2–3 см,
 * дальше решатель его выталкивает. Провал — это когда мяч ушёл глубже радиуса.
 */
const DIP = 0.035
const PENETRATION = 0.04

const waits = Array.from({ length: 24 }, (_, i) => i * 0.17)

describe('уровень 03-windmill', () => {
  const level = loadLevel('03-windmill')

  it('элементы уровня — известные препятствия', () => {
    for (const e of level.elements) {
      expect(ElementSchema.parse(e).kind).toBe('obstacle')
      if (e.kind === 'obstacle') expect(OBSTACLE_CATALOG[e.model], e.model).toBeDefined()
    }
  })

  describe.each([
    { name: 'мельница', from: [0, 3.2] as const, speed: 2.2, gate: 4 },
    { name: 'турникет', from: [0, 1.2] as const, speed: 3, gate: 2 },
  ])('$name', ({ from, speed, gate }) => {
    let runs: ({ wait: number } & ReturnType<typeof play>)[] = []
    beforeAll(() => {
      runs = waits.map((wait) => ({ wait, ...play(level, { wait, from, speed }) }))
    })

    it('мяч всегда останавливается, остаётся на трассе и не проваливается', () => {
      for (const r of runs) {
        expect(r.stopped, `wait ${r.wait}`).toBe(true)
        expect(r.minY, `wait ${r.wait}`).toBeGreaterThan(FLOOR_TOP + R - DIP)
        expect(r.y, `wait ${r.wait}`).toBeCloseTo(FLOOR_TOP + R, 2)
        expect(r.maxAbsX, `wait ${r.wait}`).toBeLessThan(0.4)
      }
    })

    it('мяч не проходит сквозь подвижные коллайдеры', () => {
      for (const r of runs) expect(r.maxPenetration, `wait ${r.wait}`).toBeLessThan(PENETRATION)
    })

    it('в зависимости от момента удара препятствие то пропускает, то отбивает мяч', () => {
      const passed = runs.filter((r) => r.z > gate + 0.4 && !r.reversed)
      const bounced = runs.filter((r) => r.reversed)
      expect(passed.length).toBeGreaterThan(0)
      expect(bounced.length).toBeGreaterThan(0)
    })
  })

  it('мяч у бортика в зоне турникета не зажимается между блоком и стенкой', () => {
    for (const x of [0.33, -0.33]) {
      const w = makeLevelWorld(level)
      w.ball.setTranslation({ x, y: FLOOR_TOP + R, z: 2 }, true)
      let minY = Infinity
      let maxAbsX = 0
      for (let i = 0; i < 60 * 6; i++) {
        w.step()
        const p = w.ball.translation()
        minY = Math.min(minY, p.y)
        maxAbsX = Math.max(maxAbsX, Math.abs(p.x))
      }
      expect(minY).toBeGreaterThan(FLOOR_TOP + R - DIP)
      expect(maxAbsX).toBeLessThan(0.4)
    }
  })
})
