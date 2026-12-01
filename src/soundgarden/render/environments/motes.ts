import { mulberry32 } from '../../math';
import { COMMON, UNIFORMS } from '../glsl';
import type { MeshDescriptor, Uniforms } from '../types';

const VERTEX = /* glsl */ `
${UNIFORMS}
${COMMON}
in vec3 position; // three stable random numbers per mote
out vec3 vCol;
out float vA;
void main() {
  float h1 = position.x;
  float h2 = position.y;
  float h3 = position.z;
  float aspect = uComp2.w;
  float rise = fract(h2 + uTime * (0.010 + 0.028 * uPart.y) * (0.4 + h3));
  float x = (h1 * 2.0 - 1.0) * aspect * 1.05 + sin(uTime * 0.35 + h3 * 40.0) * (0.02 + 0.06 * uMotion.y);
  x += uMotion2.x * rise * 0.12 * uMotion.z;
  float y = rise * 2.3 - 1.15;
  gl_Position = vec4(x / aspect, y, 0.0, 1.0);
  float tw = 0.5 + 0.5 * sin(uTime * (2.0 + h3 * 7.0) + h1 * 60.0);
  float spark = uPart.w;
  float big = step(0.82, h3);
  gl_PointSize = (1.6 + h3 * 3.5 + spark * 9.0 * big) * (uRes.y / 760.0);
  float life = smoothstep(0.0, 0.1, rise) * (1.0 - smoothstep(0.85, 1.0, rise));
  vA = tw * (0.06 + spark * 0.85 + uLight.w * 0.35) * life * uWeight;
  vCol = palette(0.55 + 0.45 * h3);
}
`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
in vec3 vCol;
in float vA;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2);
  outColor = vec4(mix(vCol, vec3(1.0), 0.35 * a) * (1.0 + 0.5 * uLight.w), a * vA);
}
`;

/** Slowly rising points of light: delicate detail whose brightness follows the generated sparkle. */
export function createMotes(common: Uniforms, weight: { value: number }, count: number, order: number, seed: number): MeshDescriptor {
  const rnd = mulberry32(seed);
  const array = new Float32Array(count * 3);
  for (let i = 0; i < array.length; i++) array[i] = rnd();
  return {
    name: 'motes',
    mode: 'points',
    vertex: VERTEX,
    fragment: FRAGMENT,
    attributes: { position: { array, itemSize: 3 } },
    draw: { count },
    blending: 'additive',
    order,
    uniforms: { ...common, uWeight: weight },
    visible: true,
  };
}
