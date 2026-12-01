import { clamp } from '../../math';
import { COMMON, UNIFORMS } from '../glsl';
import type { Environment, MeshDescriptor, Uniforms } from '../types';
import { createMotes } from './motes';

const RIBBONS = 14;
const SEGMENTS = 96;
const MOTES = 700;

/**
 * Ribbon Bloom: fronds of light that grow, sway and ripple.
 *
 * How it reads the generated parameters:
 *   geometry.curvature   smooth Hermite curves  <->  straight, kinked segments
 *   geometry.complexity  how many ribbons, how finely they wander
 *   geometry.scale       length and width of the ribbons
 *   geometry.fragmentation  gaps breaking a ribbon into pieces
 *   geometry.symmetry    bilateral mirroring of the bloom
 *   motion.flow          coherent drift (ribbons move together) vs independent
 *   motion.turbulence    amplitude of the wandering
 *   motion.pulse         a ripple travelling up every ribbon
 *   motion.direction     which way the ribbons grow
 *   particles.sparkle    the points of light drifting by
 */
const VERTEX = /* glsl */ `
${UNIFORMS}
${COMMON}
in vec3 position; // x: ribbon index, y: s along the ribbon (0 root .. 1 tip), z: side (-1 / +1)
out vec3 vCol;
out vec2 vUv;
out float vA;
out float vSeed;

uniform float uHalo; // 0 = the bright core pass, 1 = the wide soft halo pass
const float R = ${RIBBONS}.0;
vec2 dirv;
vec2 perpv;

float swayNoise(float id, float s, float idOff) {
  float steps = 3.0 + 5.0 * uGeo.z;
  float x = s * steps + idOff;
  float i = floor(x);
  float f = fract(x);
  float t = uTime * 0.22 + id * 0.17;
  float n0 = vnoise(vec2(i, t));
  float n1 = vnoise(vec2(i + 1.0, t));
  float curved = mix(n0, n1, f * f * (3.0 - 2.0 * f));
  float straight = mix(n0, n1, f);
  return mix(curved, straight, clamp(uMorph.y * 1.3, 0.0, 1.0));
}

vec2 centre(float id, float s, float h, float h2) {
  float aspect = uComp2.w;
  float span = mix(0.7, 1.4, uComp.z) * max(aspect, 1.0) * 0.95;
  float across = (id / (R - 1.0) - 0.5) * 2.0 + (h - 0.5) * 0.18;
  vec2 root = -dirv * 1.15 + vec2(uComp.x * 0.35 * aspect, uComp.y * 0.25);
  vec2 B = root + perpv * across * span;
  float len = (1.35 + 0.8 * uGeo.w) * (0.62 + 0.5 * h2);
  vec2 P = B + dirv * (s * len);
  float amp = (0.10 + 0.42 * uMotion2.z + 0.55 * uMotion.y) * pow(s, 1.15) * (0.6 + 0.8 * h2) * (0.65 + 0.5 * uGeo.w);
  float idOff = id * mix(7.3, 0.35, uMotion.z);
  float sw = swayNoise(id, s, idOff);
  sw += (0.04 + 0.10 * uGeo2.x) * vnoise(vec2(s * (8.0 + 14.0 * uGeo2.x) + id * 3.1, uTime * 0.5)) * s;
  P += perpv * sw * amp * 1.4;
  P += perpv * sin(s * 13.0 - uTime * 2.6 + id) * uMotion.w * 0.045 * s;
  float mirror = step(0.5, fract(id * 0.5)) * smoothstep(0.55, 0.95, uGeo2.y);
  P.x = mix(P.x, -P.x, mirror);
  return P;
}

float widthAt(float s, float h) {
  float ang = 1.0 - uGeo.x;
  float prof = pow(max(sin(PI * pow(s, 0.8)), 0.0), mix(0.6, 1.8, ang));
  return (0.034 + 0.070 * uGeo.w) * (0.7 + 0.6 * h) * prof * (1.0 + 0.6 * uMotion.w) * (1.0 + uHalo * 1.7);
}

void main() {
  float id = position.x;
  float s = position.y;
  float side = position.z;
  dirv = normalize(uMotion2.xy + vec2(1e-4));
  perpv = vec2(-dirv.y, dirv.x);
  float h = hash11(id * 1.37 + uGeo2.w * 3.1);
  float h2 = hash11(id * 7.77 + uGeo2.w * 1.3);
  float count = mix(4.0, R, uGeo.z);
  float visible = step(id + 0.5, count);

  vec2 c = centre(id, s, h, h2);
  vec2 ca = centre(id, min(s + 0.012, 1.0), h, h2);
  vec2 cb = centre(id, max(s - 0.012, 0.0), h, h2);
  vec2 t = normalize(ca - cb + vec2(1e-6));
  vec2 n = vec2(-t.y, t.x);
  vec2 P = c + n * side * widthAt(s, h);
  gl_Position = vec4(P.x / uComp2.w, P.y, 0.0, 1.0);
  if (visible < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  float ct = mix(fract(h * 0.5 + s * 0.45 + 0.08 * id), s * 0.7 + h * 0.3, 0.5);
  vCol = palette(clamp(0.12 + 0.82 * ct, 0.0, 1.0));
  float fade = smoothstep(0.0, 0.14, s) * (1.0 - smoothstep(0.82, 1.0, s));
  vA = fade * uWeight * (0.55 + 0.45 * h2);
  vUv = vec2(s, side);
  vSeed = h;
}
`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
${COMMON}
in vec3 vCol;
in vec2 vUv;
in float vA;
in float vSeed;
uniform float uHalo;
out vec4 outColor;
void main() {
  float ax = abs(vUv.y);
  float soft = mix(0.25, 0.85, uComp2.y);
  soft = mix(soft, 0.98, uHalo);
  float edge = 1.0 - smoothstep(soft, 1.0, ax);
  float core = exp(-ax * ax * 5.0);
  // fragmentation breaks the ribbon into pieces
  float gapN = vnoise(vec2(vUv.x * 16.0 + vSeed * 20.0, vSeed * 5.0 + uTime * 0.1));
  float thr = -1.3 + 1.8 * uGeo.y;
  float keep = smoothstep(thr - 0.12, thr + 0.12, gapN);
  float a = edge * (0.2 + 0.7 * core) * vA * keep * (0.35 + 0.95 * uLight.x);
  a *= mix(1.0, 0.16, uHalo);
  vec3 col = vCol * (0.7 + 0.7 * core + 0.4 * uLight.y);
  col *= 1.0 + uLight.w * 0.8;
  outColor = vec4(col, a);
}
`;

function buildGeometry(): { position: Float32Array; index: Uint16Array } {
  const perRibbon = (SEGMENTS + 1) * 2;
  const position = new Float32Array(RIBBONS * perRibbon * 3);
  const index = new Uint16Array(RIBBONS * SEGMENTS * 6);
  let p = 0;
  let q = 0;
  for (let r = 0; r < RIBBONS; r++) {
    const base = r * perRibbon;
    for (let s = 0; s <= SEGMENTS; s++) {
      const t = s / SEGMENTS;
      position.set([r, t, -1], p);
      position.set([r, t, 1], p + 3);
      p += 6;
      if (s < SEGMENTS) {
        const a = base + s * 2;
        index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], q);
        q += 6;
      }
    }
  }
  return { position, index };
}

export function createRibbonBloom(common: Uniforms): Environment {
  const weight = { value: 0 };
  const { position, index } = buildGeometry();
  const make = (name: string, halo: number, order: number): MeshDescriptor => ({
    name,
    mode: 'triangles',
    vertex: VERTEX,
    fragment: FRAGMENT,
    attributes: { position: { array: position, itemSize: 3 } },
    index,
    draw: { count: index.length },
    blending: 'additive',
    order,
    uniforms: { ...common, uWeight: weight, uHalo: { value: halo } },
    visible: false,
  });
  const halo = make('ribbons-halo', 1, 19);
  const ribbons = make('ribbons', 0, 20);
  const motes = createMotes(common, weight, MOTES, 21, 1337);
  motes.visible = false;
  return {
    id: 'ribbons',
    meshes: [halo, ribbons, motes],
    setWeight(w) {
      weight.value = w;
      const on = w > 0.002;
      halo.visible = on;
      ribbons.visible = on;
      motes.visible = on;
    },
    update(p, quality, _clock) {
      motes.draw.count = Math.floor(MOTES * clamp(0.25 + 0.75 * p.density) * clamp(quality, 0.4, 1));
    },
  };
}
