import { useMemo } from 'react'
import { BackSide, Color, ShaderMaterial, Vector3 } from 'three'
import { SUN_DIRECTION, type SkyPalette } from './palette'

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w; // всегда на дальней плоскости
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 zenith;
  uniform vec3 sky;
  uniform vec3 horizon;
  uniform vec3 below;
  uniform vec3 sunColor;
  uniform vec3 sunDir;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 c = mix(horizon, sky, smoothstep(0.0, 0.25, h));
    c = mix(c, zenith, smoothstep(0.25, 0.9, h));
    c = mix(c, below, smoothstep(0.0, -0.15, h));
    float s = max(dot(d, sunDir), 0.0);
    c += sunColor * (pow(s, 24.0) * 0.35 + pow(s, 400.0) * 0.6);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/**
 * Небо: градиент своей палитры от горизонта к зениту и мягкий ореол солнца.
 * Купол радиусом 150 м с центром в начале координат: камера не отходит от трассы дальше 12 м,
 * так что купол всегда вокруг неё; рисуется на дальней плоскости и без тумана.
 */
export function SkyDome({ palette }: { palette: SkyPalette }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          zenith: { value: new Color(palette.zenith) },
          sky: { value: new Color(palette.sky) },
          horizon: { value: new Color(palette.horizon) },
          below: { value: new Color(palette.below) },
          sunColor: { value: new Color(palette.sun) },
          sunDir: { value: new Vector3(...SUN_DIRECTION).normalize() },
        },
        vertexShader,
        fragmentShader,
        side: BackSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    [palette],
  )
  return (
    <mesh material={material} renderOrder={-1} frustumCulled={false} scale={150}>
      <sphereGeometry args={[1, 32, 16]} />
    </mesh>
  )
}
