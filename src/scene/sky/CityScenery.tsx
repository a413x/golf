/**
 * Город под трассой и вокруг неё (тема `city`): асфальт, кварталы с тротуарами, дома и небоскрёбы.
 * Всё — одна склеенная геометрия с цветом вершин (один draw call), как долина парка (`Scenery.tsx`).
 * Окна рисует шейдер: сетка по мировым координатам на вертикальных гранях, без текстур.
 *
 * Ближние к трассе дома ниже её уровня (камера кружит вокруг мяча и не должна упираться в стены),
 * дальше — выше, на горизонте небоскрёбы закрывают его и тонут в дымке.
 */
import { useMemo } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  MeshStandardMaterial,
  PlaneGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CITY_PALETTE as P } from './palette'
import { addClouds, GROUND_Y, pick, piece, rng } from './Scenery'

/** Шаг сетки кварталов, м: квартал и улица. */
const BLOCK = 9
const STREET = 3
/** Город до этого расстояния от центра трассы, м. */
const CITY_RADIUS = 95
/** Свободная площадь вокруг трассы, м: под ней лежит тень «острова». */
const PLAZA_MARGIN = 6
/** Ближняя зона (от края трассы, м): дома заметно ниже уровня трассы. */
const NEAR_ZONE = 14
/** Высота этажа и шаг окон по горизонтали, м. */
const FLOOR_H = 1.1
const WINDOW_STEP = 1.2

/** Коробка с основанием в y = 0: удобно ставить на землю. */
const box = () => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)

function buildCity(radius: number) {
  const rand = rng(20261201)
  const parts: BufferGeometry[] = []

  // Асфальт: одна большая плита.
  parts.push(
    piece(
      new PlaneGeometry(CITY_RADIUS * 2.2, CITY_RADIUS * 2.2).rotateX(-Math.PI / 2),
      P.ground,
      [0, GROUND_Y, 0],
      [1, 1, 1],
    ),
  )

  const plaza = radius + PLAZA_MARGIN
  const n = Math.ceil(CITY_RADIUS / (BLOCK + STREET))
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const cx = i * (BLOCK + STREET)
      const cz = j * (BLOCK + STREET)
      const dist = Math.hypot(cx, cz)
      if (dist > CITY_RADIUS) continue
      // Площадь под трассой свободна: там лежит её тень.
      if (Math.max(Math.abs(cx), Math.abs(cz)) - BLOCK / 2 < plaza) continue
      // Тротуар квартала.
      parts.push(piece(box(), pick(P.pavement, rand), [cx, GROUND_Y, cz], [BLOCK, 0.15, BLOCK]))
      // Высота: у трассы низкие дома, дальше выше, на горизонте небоскрёбы.
      const edge = dist - radius
      const maxH = edge < NEAR_ZONE ? -GROUND_Y - 3 : Math.min(42, 6 + (edge - NEAR_ZONE) * 0.9)
      const lots = rand() < 0.35 ? 1 : 4
      for (let k = 0; k < lots; k++) {
        const size = lots === 1 ? BLOCK - 1.6 : BLOCK / 2 - 1
        const ox = lots === 1 ? 0 : (k % 2 ? 1 : -1) * (BLOCK / 4)
        const oz = lots === 1 ? 0 : (k < 2 ? 1 : -1) * (BLOCK / 4)
        const w = size * (0.7 + rand() * 0.3)
        const d = size * (0.7 + rand() * 0.3)
        const h = Math.max(2.2, maxH * (0.45 + rand() * 0.55))
        const x = cx + ox
        const z = cz + oz
        const base = GROUND_Y + 0.15
        parts.push(piece(box(), pick(P.buildings, rand), [x, base, z], [w, h, d]))
        // Уступ у высоких: верхний ярус уже основания.
        let top = base + h
        if (h > 12 && rand() < 0.6) {
          const h2 = h * (0.2 + rand() * 0.25)
          parts.push(piece(box(), pick(P.buildings, rand), [x, top, z], [w * 0.65, h2, d * 0.65]))
          top += h2
        }
        // Крыша: надстройка, у небоскрёбов — антенна.
        parts.push(piece(box(), P.roof, [x + w * 0.15, top, z - d * 0.1], [w * 0.3, 0.6, d * 0.3]))
        if (h > 24 && rand() < 0.5)
          parts.push(
            piece(new CylinderGeometry(0.06, 0.08, 1, 5), P.roof, [x, top + 2, z], [1, 4, 1]),
          )
      }
    }

  addClouds(parts, rand, P.cloud)
  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return merged
}

/**
 * Материал домов: цвет вершин плюс окна шейдером. На вертикальных гранях выше первого метра
 * от земли — сетка окон (этаж FLOOR_H, шаг WINDOW_STEP) цвета стекла; крыши и асфальт без окон.
 */
function buildingMaterial() {
  const m = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.6,
  })
  const glass = new Color(P.glass)
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGlass = { value: glass }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vCityPos;\nvarying vec3 vCityNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vCityPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vCityNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vCityPos;\nvarying vec3 vCityNormal;\nuniform vec3 uGlass;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (abs(vCityNormal.y) < 0.3 && vCityPos.y > ${(GROUND_Y + 1.2).toFixed(2)}) {
  float u = abs(vCityNormal.x) > 0.5 ? vCityPos.z : vCityPos.x;
  vec2 cell = fract(vec2(u / ${WINDOW_STEP.toFixed(2)}, vCityPos.y / ${FLOOR_H.toFixed(2)}));
  float win = step(0.18, cell.x) * step(cell.x, 0.82) * step(0.25, cell.y) * step(cell.y, 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, uGlass, win * 0.85);
}`,
      )
  }
  m.customProgramCacheKey = () => 'city-buildings'
  return m
}

/** Город вокруг трассы. radius — полудиагональ трассы: дома не ближе её края плюс площадь. */
export function CityScenery({
  center,
  radius,
}: {
  center: readonly [number, number]
  radius: number
}) {
  const geometry = useMemo(() => buildCity(radius), [radius])
  const material = useMemo(() => buildingMaterial(), [])
  return <mesh geometry={geometry} material={material} position={[center[0], 0, center[1]]} />
}
