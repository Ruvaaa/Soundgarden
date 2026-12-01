import { COMMON, UNIFORMS } from '../glsl';
import type { Environment, Uniforms } from '../types';

const VERTEX = /* glsl */ `
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * The shared atmosphere: background gradient, the glow of the light source,
 * film grain and vignette. It is the common "air" every environment sits in,
 * lit by the generated colour and by the light / composition parameters.
 */
const FRAGMENT = /* glsl */ `
${UNIFORMS}
${COMMON}
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uComp2.w;
  vec3 col = mix(uBgBot, uBgTop, smoothstep(0.0, 1.0, uv.y));

  // a drifting light source placed by the composition
  vec2 p = (uv * 2.0 - 1.0) * vec2(aspect, 1.0);
  vec2 f = vec2(uComp.x * aspect * 0.55, uComp.y * 0.5 + 0.1);
  float d = length(p - f);
  float breathe = 1.0 + 0.5 * uMotion.w + 0.35 * uLight.w;
  float size = 0.45 + 0.9 * uLight.y + 0.4 * uComp.z;
  float glow = exp(-d * d / (size * size)) * (0.1 + 0.5 * uLight.x * (0.4 + uLight.y)) * breathe;
  col += uGlow * glow;
  col += uGlow * exp(-d * 4.0) * 0.12 * uLight.x;

  // softer secondary glow low in the frame, on the horizon
  float h = uComp2.x * 1.4 - 0.9;
  col += mix(uPal1, uPal3, 0.4) * exp(-pow((p.y - h) * 2.2, 2.0)) * 0.05 * (0.4 + uLight.y);

  float vig = smoothstep(1.55, 0.35, length(p * vec2(0.78, 1.0)));
  col *= 0.55 + 0.45 * vig;

  // grain doubles as dither against banding in the dark gradients
  float g = hash21(gl_FragCoord.xy + fract(uTime * 0.37) * 211.0) - 0.5;
  col += g * (0.012 + 0.07 * uComp2.z);
  outColor = vec4(col, 1.0);
}
`;

export function createAtmosphere(common: Uniforms): Environment {
  const position = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  const mesh = {
    name: 'atmosphere',
    mode: 'triangles' as const,
    vertex: VERTEX,
    fragment: FRAGMENT,
    attributes: { position: { array: position, itemSize: 3 } },
    draw: { count: 3 },
    blending: 'none' as const,
    order: 0,
    uniforms: { ...common, uWeight: { value: 1 } },
    visible: true,
  };
  return {
    id: 'atmosphere',
    meshes: [mesh],
    setWeight: () => undefined,
    update: () => undefined,
  };
}
