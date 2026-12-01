import { clamp, mulberry32 } from '../../math';
import { COMMON, UNIFORMS } from '../glsl';
import type { Environment, MeshDescriptor, Uniforms } from '../types';

const POINTS = 9000;

/**
 * Particle Garden: blooms that grow seed heads and scatter motes, petals and fireflies.
 *
 * It is drawn entirely on the GPU from a fixed cloud of random numbers, so the
 * CPU only writes parameters. How it reads the generated parameters:
 *   geometry.complexity   how many blooms (1-3), arms per bloom, seed-head size
 *   morph.angular         motes snap to rigid radial rays and stretch into streaks
 *   geometry.fragmentation / morph.fragmented  motes break up and scatter
 *   motion.flow + particles.cohesion   tidy spiral arms (sustained tonal music) ...
 *   motion.turbulence     ... versus scattered, noisy drift (irregular music)
 *   particles.burst       a ring of motes thrown outwards on a strong transient
 *   particles.sparkle     fireflies and the twinkle of fine detail (spectral brightness)
 *   contour               every dot of a seed head is one slice of the spectrum
 *   composition           where the blooms sit and how far they spread
 */
const VERTEX = /* glsl */ `
${UNIFORMS}
${COMMON}
uniform vec4 uBurst; // seconds since the last burst, its strength
in vec3 position;    // three stable random numbers per particle
out vec3 vCol;
out float vA;
out vec2 vDir;
out float vElong;
out float vKind;

const float GOLDEN = 2.39996323;

vec2 bloomCentre(float k) {
  float aspect = uComp2.w;
  vec2 c = k < 0.5 ? vec2(uComp.x * 0.3 * aspect, -0.02 + uComp.y * 0.2)
         : (k < 1.5 ? vec2(-0.52 * aspect, 0.30) : vec2(0.52 * aspect, 0.34));
  c += 0.07 * vec2(vnoise(vec2(k * 3.1, uTime * 0.05)), vnoise(vec2(k * 5.3 + 9.0, uTime * 0.05)));
  return c;
}

void main() {
  float a = position.x;
  float b = position.y;
  float c = position.z;
  float h4 = hash11(a * 91.7 + b * 13.3 + c * 7.1);
  float h5 = hash11(h4 * 53.1 + a * 17.0);
  float aspect = uComp2.w;
  float nB = 1.0 + floor(uGeo.z * 2.99);
  float k = floor(fract(c * 7.31 + a * 3.7) * nB);
  vec2 C = bloomCentre(k);
  float phase = uTime * 0.15 + k * 2.0;
  float spreadF = 0.55 + 0.75 * uComp.z;
  float shock = uBurst.y * exp(-uBurst.x * 2.4);
  float pxScale = uRes.y / 760.0;

  vec2 P = vec2(0.0);
  float size = 1.0;
  float alpha = 0.0;
  float kind = 0.0;
  vec3 col = palette(0.5);
  vec2 dir = vec2(0.0, 1.0);
  float elong = clamp(uMorph.y * 1.2 + uMorph.z * 0.6, 0.0, 1.2);

  if (a < 0.62) {
    // ---- motes thrown out of the blooms along spiral arms ----
    float arms = 5.0 + floor(uGeo.z * 7.0);
    float rate = 0.07 + 0.16 * uPart.y;
    float u = fract(b + uTime * rate * (0.6 + 0.8 * h4));
    float armIdx = floor(h5 * arms);
    float th = armIdx / arms * TAU + phase + u * (1.0 + 3.2 * uMotion.z * uPart2.z);
    float q = TAU / 12.0;
    th = mix(th, floor(th / q + 0.5) * q, uMorph.y * 0.8);
    float R = (0.16 + 0.62 * uGeo.w) * spreadF * pow(u, 0.72) * (0.55 + 0.7 * h5);
    R += shock * (0.10 + 0.5 * h5) * (0.5 + uPart2.y);
    dir = vec2(cos(th), sin(th));
    P = C + dir * R;
    P += uMotion.y * 0.22 * u * vec2(vnoise(vec2(h4 * 30.0 + uTime * 0.4, k)), vnoise(vec2(h5 * 30.0, uTime * 0.37 + 4.0)));
    float life = pow(max(sin(PI * u), 0.0), 0.8);
    size = (3.2 + 8.0 * h5 * h5) * (0.6 + uPart.z) * (0.5 + 0.5 * life) * (1.0 + 0.6 * uLight.w + 0.8 * shock);
    alpha = life * (0.42 + 0.8 * uLight.x) * 0.95;
    // fragmentation: some motes drop out, so the structure looks broken up
    alpha *= 1.0 - step(1.0 - uGeo.y * 0.55, fract(h4 * 7.0 + floor(uTime * 0.8 + h5 * 5.0) * 0.13));
    col = palette(0.10 + 0.62 * fract(armIdx / arms * 0.8 + h4 * 0.2) + 0.25 * u);
    kind = 0.0;
  } else if (a < 0.76) {
    // ---- seed head: a phyllotaxis spiral where every dot is one slice of the spectrum ----
    float N = 70.0 + 100.0 * uGeo.z;
    float n = floor(b * N) + 1.0;
    float r = sqrt(n) * (0.017 + 0.011 * uGeo.w);
    float th = n * GOLDEN + phase * 0.6;
    P = C + r * vec2(cos(th), sin(th));
    float ci = n / N;
    float amp = uContour[int(clamp(ci * 15.0, 0.0, 15.0))];
    size = (3.4 + 10.0 * amp + 3.0 * uPart.w) * (1.0 + 0.5 * shock);
    alpha = (0.10 + 0.85 * amp) * (0.35 + 0.8 * uLight.x);
    col = palette(0.55 + 0.4 * ci);
    kind = 2.0;
    elong = 0.0;
  } else if (a < 0.92) {
    // ---- fireflies: fine light, brightness follows spectral brightness ----
    float y = fract(c + uTime * (0.012 + 0.03 * uPart.y) * (0.5 + h4)) * 2.3 - 1.15;
    float x = (b * 2.0 - 1.0) * aspect * 1.05 + sin(uTime * 0.4 + h4 * 40.0) * (0.03 + 0.07 * uMotion.y);
    P = vec2(x, y);
    float tw = 0.5 + 0.5 * sin(uTime * (2.0 + h4 * 6.0) + b * 60.0);
    float life = smoothstep(0.0, 0.1, (y + 1.15) / 2.3) * (1.0 - smoothstep(0.85, 1.0, (y + 1.15) / 2.3));
    size = 3.0 + 3.5 * h4 + uPart.w * 11.0 * step(0.7, h4);
    alpha = tw * (0.05 + uPart.w * 0.9 + uLight.w * 0.4) * life;
    col = palette(0.6 + 0.4 * h4);
    kind = 1.0;
    elong = 0.0;
  } else {
    // ---- petals: larger, slowly turning, drifting outwards ----
    float u = fract(b + uTime * 0.045 * (0.6 + h4));
    float th = c * TAU + phase * 0.5 + u * 1.6;
    float R = u * (0.45 + 0.6 * uGeo.w) * spreadF + shock * 0.15;
    P = C + R * vec2(cos(th), sin(th));
    float life = sin(PI * u);
    size = (12.0 + 14.0 * h4) * (0.5 + uPart.z);
    alpha = 0.42 * life * (0.3 + 0.7 * uLight.x);
    float rot = th + 1.57 + uTime * (0.3 + h4);
    dir = vec2(cos(rot), sin(rot));
    col = palette(0.45 + 0.4 * h4);
    kind = 3.0;
  }

  gl_Position = vec4(P.x / aspect, P.y, 0.0, 1.0);
  gl_PointSize = size * pxScale;
  vCol = col;
  vA = alpha * uWeight;
  vDir = dir;
  vElong = elong;
  vKind = kind;
}
`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
in vec3 vCol;
in float vA;
in vec2 vDir;
in float vElong;
in float vKind;
out vec4 outColor;
void main() {
  vec2 pc = (gl_PointCoord - 0.5) * 2.0;
  pc.y = -pc.y;
  vec2 d = normalize(vDir + vec2(1e-5));
  vec2 q = vec2(dot(pc, d), dot(pc, vec2(-d.y, d.x)));
  float el = vKind > 2.5 ? 2.2 : 1.0 + vElong * 2.5;
  q.y *= el;
  float r = length(q);
  float falloff = vKind > 2.5 ? 1.3 : 2.2;
  float a = pow(clamp(1.0 - r, 0.0, 1.0), falloff);
  float core = exp(-r * r * 6.0);
  vec3 col = mix(vCol, vec3(1.0), 0.3 * core) * (1.0 + 0.5 * uLight.w);
  outColor = vec4(col, a * vA);
}
`;

const GLOW_VERTEX = /* glsl */ `
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Soft light pooled around each bloom. Full-screen, so it never depends on point-size limits. */
const GLOW_FRAGMENT = /* glsl */ `
${UNIFORMS}
${COMMON}
out vec4 outColor;
vec2 bloomCentre(float k) {
  float aspect = uComp2.w;
  vec2 c = k < 0.5 ? vec2(uComp.x * 0.3 * aspect, -0.02 + uComp.y * 0.2)
         : (k < 1.5 ? vec2(-0.52 * aspect, 0.30) : vec2(0.52 * aspect, 0.34));
  c += 0.07 * vec2(vnoise(vec2(k * 3.1, uTime * 0.05)), vnoise(vec2(k * 5.3 + 9.0, uTime * 0.05)));
  return c;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (uv * 2.0 - 1.0) * vec2(uComp2.w, 1.0);
  float nB = 1.0 + floor(uGeo.z * 2.99);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    if (k >= nB) break;
    float d = length(p - bloomCentre(k));
    float s = (0.20 + 0.24 * uLight.y + 0.16 * uLight.w) * (k < 0.5 ? 1.15 : 0.85);
    acc += palette(0.45 + 0.2 * k) * exp(-d * d / (s * s));
  }
  float strength = (0.04 + 0.16 * uLight.x * (0.4 + uLight.y) + 0.12 * uLight.w) * uWeight;
  outColor = vec4(acc * strength, 1.0);
}
`;

export function createParticleGarden(common: Uniforms): Environment {
  const weight = { value: 0 };
  const burst = { value: [100, 0, 0, 0] };

  const rnd = mulberry32(4242);
  const cloud = new Float32Array(POINTS * 3);
  for (let i = 0; i < cloud.length; i++) cloud[i] = rnd();

  const particles: MeshDescriptor = {
    name: 'garden-particles',
    mode: 'points',
    vertex: VERTEX,
    fragment: FRAGMENT,
    attributes: { position: { array: cloud, itemSize: 3 } },
    draw: { count: POINTS },
    blending: 'additive',
    order: 21,
    uniforms: { ...common, uWeight: weight, uBurst: burst },
    visible: false,
  };
  const glow: MeshDescriptor = {
    name: 'garden-glow',
    mode: 'triangles',
    vertex: GLOW_VERTEX,
    fragment: GLOW_FRAGMENT,
    attributes: { position: { array: new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), itemSize: 3 } },
    draw: { count: 3 },
    blending: 'additive',
    order: 19,
    uniforms: { ...common, uWeight: weight },
    visible: false,
  };

  let lastCount = -1;
  let burstClock = -100;
  let burstPower = 0;

  return {
    id: 'garden',
    meshes: [glow, particles],
    setWeight(w) {
      weight.value = w;
      const on = w > 0.002;
      particles.visible = on;
      glow.visible = on;
    },
    update(p, quality, clock) {
      if (lastCount < 0) lastCount = p.eventCount;
      if (p.eventCount !== lastCount) {
        lastCount = p.eventCount;
        if (p.pulse > 0.3) {
          burstClock = clock;
          burstPower = p.pulse;
        }
      }
      const v = burst.value;
      v[0] = Math.max(0, clock - burstClock);
      v[1] = burstPower;
      const q = clamp(quality, 0.4, 1);
      particles.draw.count = Math.floor(POINTS * (0.2 + 0.8 * clamp(p.density)) * (0.4 + 0.6 * q));
    },
  };
}
