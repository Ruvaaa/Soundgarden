import { clamp } from '../../math';
import { COMMON, UNIFORMS } from '../glsl';
import type { Environment, MeshDescriptor, Uniforms } from '../types';
import { createMotes } from './motes';

const LAYERS = 14;
const COLUMNS = 240;
const MOTES = 420;

/**
 * Generative Waves: layered ridges, near ones large and slow, far ones fine and quick.
 *
 * How it reads the generated parameters:
 *   contour             every layer listens to its own slice of the spectrum
 *                       (near = low frequencies ... far = high), so the geometry IS the spectrum
 *   geometry.curvature  sine-like swells  <->  triangular, faceted ridges
 *   geometry.fragmentation  ridges break into stepped plateaus
 *   geometry.complexity number of layers and harmonics
 *   geometry.scale      amplitude of the swells
 *   motion.pulse        a swell that rolls through every layer on a beat
 *   motion.flow         steadier drift (sustained tonal content)
 *   composition.horizon where the ridges sit in the frame
 *   particles.sparkle   fine ripples on far layers and the rising lights
 */
const shaderHeader = (crest: boolean): string => /* glsl */ `
${crest ? '#define CREST' : ''}
${UNIFORMS}
${COMMON}
in vec3 position; // x: layer id, y: position along the width 0..1, z: side (fill: 0 top / 1 bottom, crest: -1 / +1)
out vec3 vCol;
out float vA;
out float vV;

const float L = ${LAYERS}.0;

float layerCount() { return mix(5.0, L, uGeo.z); }
float depthOf(float id) {
  float n = layerCount();
  return n <= 1.0 ? 1.0 : id / (n - 1.0);
}

/* the spectrum slice this layer listens to: near layers = bass, far layers = treble */
float bandAt(float d) {
  float f = clamp((1.0 - d) * 0.92, 0.0, 1.0) * 15.0;
  int i0 = int(floor(f));
  int i1 = min(i0 + 1, 15);
  return mix(uContour[i0], uContour[i1], fract(f));
}

float ridgeAt(float id, float d, float x) {
  float seed = uGeo2.w;
  float band = bandAt(d);
  float baseY = mix(0.52, -0.86, pow(d, 0.8)) + (uComp2.x - 0.5) * 0.40 + uComp.y * 0.10;
  float amp = (0.05 + 0.24 * d) * mix(0.8, 1.35, uGeo.w) * (0.55 + 1.7 * band + 0.6 * uLight.x);
  float wl = mix(1.4, 4.0, uGeo.z) * (1.0 + (1.0 - d) * 1.2);
  float ph = x * wl + uTime * (0.10 + 0.30 * (1.0 - d)) * (0.4 + uMotion.z) + id * 1.7 + seed * 5.0;
  float sharp = (1.0 - uGeo.x) * 0.9;
  float w = mix(sin(ph), tri(ph), sharp);
  w += 0.5 * uGeo.z * mix(sin(ph * 2.1 + 1.3), tri(ph * 2.1 + 1.3), sharp);
  float organic = vnoise(vec2(x * 1.2 + id * 1.7, uTime * 0.07 * (0.5 + d) + seed));
  float y = baseY + amp * (0.45 * w + 0.9 * organic * (0.4 + 0.6 * uMotion.y + 0.4 * uGeo.x));
  float slabs = mix(5.0, 16.0, uGeo.y);
  float slab = floor((x / uComp2.w * 0.5 + 0.5) * slabs + id * 0.37);
  y += (hash11(slab + id * 31.7 + seed) - 0.5) * uGeo.y * 0.14 * (0.3 + d);
  y += (1.0 - d) * uPart.w * 0.012 * sin(x * 38.0 + uTime * 3.0 + id);
  y += sin(x * 4.0 - uTime * 2.6 + id * 0.7) * uMotion.w * 0.05 * (0.3 + d);
  return y;
}

float ridge(float id, float d, float x) {
  float stepw = mix(0.0, 0.42, (1.0 - uGeo.x) * 0.8 + uMorph.y * 0.3);
  if (stepw < 0.03) return ridgeAt(id, d, x);
  float x0 = floor(x / stepw) * stepw;
  float t = (x - x0) / stepw;
  return mix(ridgeAt(id, d, x0), ridgeAt(id, d, x0 + stepw), t);
}
`;

const FILL_VERTEX = /* glsl */ `
${shaderHeader(false)}
void main() {
  float id = position.x;
  float t = position.y;
  float side = position.z;
  float d = depthOf(id);
  float x = (t * 2.0 - 1.0) * uComp2.w * 1.04;
  float y = side > 0.5 ? -1.2 : ridge(id, d, x);
  gl_Position = vec4(x / uComp2.w, y, 0.0, 1.0);
  if (id + 0.5 > layerCount()) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float ci = clamp(0.08 + 0.80 * d + 0.12 * bandAt(d), 0.0, 1.0);
  vec3 base = palette(ci);
  vCol = mix(uBgBot * 0.9 + uPal0 * 0.12, base, 0.40 + 0.55 * d);
  vA = (0.55 + 0.4 * d) * uWeight;
  vV = side;
}
`;

const FILL_FRAGMENT = /* glsl */ `
${UNIFORMS}
in vec3 vCol;
in float vA;
in float vV;
out vec4 outColor;
void main() {
  vec3 col = mix(vCol, uBgBot * 0.5, smoothstep(0.0, 1.0, vV) * 0.85);
  outColor = vec4(col * (0.8 + 0.5 * uLight.x), vA);
}
`;

const CREST_VERTEX = /* glsl */ `
${shaderHeader(true)}
void main() {
  float id = position.x;
  float t = position.y;
  float side = position.z;
  float d = depthOf(id);
  float band = bandAt(d);
  float x = (t * 2.0 - 1.0) * uComp2.w * 1.04;
  float y = ridge(id, d, x) + side * (0.0035 + 0.006 * d + 0.006 * band);
  gl_Position = vec4(x / uComp2.w, y, 0.0, 1.0);
  if (id + 0.5 > layerCount()) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float ci = clamp(0.28 + 0.70 * d + 0.12 * band, 0.0, 1.0);
  vCol = palette(ci) * (0.9 + 0.5 * band + 0.6 * uLight.w);
  vA = (0.12 + 0.34 * d + 0.40 * band) * (0.4 + 0.8 * uLight.x) * uWeight;
  vV = side;
}
`;

const CREST_FRAGMENT = /* glsl */ `
${UNIFORMS}
in vec3 vCol;
in float vA;
in float vV;
out vec4 outColor;
void main() {
  float e = 1.0 - vV * vV;
  outColor = vec4(vCol, vA * e);
}
`;

function buildGeometry(sides: [number, number]): { position: Float32Array; index: Uint16Array } {
  const perLayer = (COLUMNS + 1) * 2;
  const position = new Float32Array(LAYERS * perLayer * 3);
  const index = new Uint16Array(LAYERS * COLUMNS * 6);
  let p = 0;
  let q = 0;
  for (let l = 0; l < LAYERS; l++) {
    const base = l * perLayer;
    for (let c = 0; c <= COLUMNS; c++) {
      const t = c / COLUMNS;
      position.set([l, t, sides[0]], p);
      position.set([l, t, sides[1]], p + 3);
      p += 6;
      if (c < COLUMNS) {
        const a = base + c * 2;
        index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], q);
        q += 6;
      }
    }
  }
  return { position, index };
}

export function createGenerativeWaves(common: Uniforms): Environment {
  const weight = { value: 0 };
  const fillGeo = buildGeometry([0, 1]);
  const crestGeo = buildGeometry([-1, 1]);
  const fill: MeshDescriptor = {
    name: 'waves-fill',
    mode: 'triangles',
    vertex: FILL_VERTEX,
    fragment: FILL_FRAGMENT,
    attributes: { position: { array: fillGeo.position, itemSize: 3 } },
    index: fillGeo.index,
    draw: { count: fillGeo.index.length },
    blending: 'normal',
    order: 10,
    uniforms: { ...common, uWeight: weight },
    visible: false,
  };
  const crest: MeshDescriptor = {
    name: 'waves-crest',
    mode: 'triangles',
    vertex: CREST_VERTEX,
    fragment: CREST_FRAGMENT,
    attributes: { position: { array: crestGeo.position, itemSize: 3 } },
    index: crestGeo.index,
    draw: { count: crestGeo.index.length },
    blending: 'additive',
    order: 11,
    uniforms: { ...common, uWeight: weight },
    visible: false,
  };
  const lights = createMotes(common, weight, MOTES, 12, 9001);
  lights.visible = false;
  return {
    id: 'waves',
    meshes: [fill, crest, lights],
    setWeight(w) {
      weight.value = w;
      const on = w > 0.002;
      fill.visible = on;
      crest.visible = on;
      lights.visible = on;
    },
    update(p, quality, _clock) {
      lights.draw.count = Math.floor(MOTES * clamp(0.3 + 0.7 * p.density) * clamp(quality, 0.4, 1));
    },
  };
}
