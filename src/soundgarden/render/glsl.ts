/**
 * GLSL ES 3.00 shared chunks. The backends add the `#version 300 es` line.
 * Every shader declares the same uniform block (unused ones are optimised away),
 * with identical precision in both stages as GLSL requires.
 */
export const UNIFORMS = /* glsl */ `
precision highp float;
precision highp int;
uniform float uTime;
uniform vec2 uRes;
uniform float uPixelRatio;
uniform vec3 uPal0;
uniform vec3 uPal1;
uniform vec3 uPal2;
uniform vec3 uPal3;
uniform vec3 uPal4;
uniform vec3 uBgTop;
uniform vec3 uBgBot;
uniform vec3 uGlow;
uniform vec4 uMorph;   // organic, angular, fragmented, layered
uniform vec4 uGeo;     // curvature, fragmentation, complexity, scale
uniform vec4 uGeo2;    // detail, symmetry, wave, seed
uniform vec4 uMotion;  // speed, turbulence, flow, pulse
uniform vec4 uMotion2; // dirX, dirY, sway, rotation
uniform vec4 uPart;    // density, velocity, size, sparkle
uniform vec4 uPart2;   // burst, burstSize, cohesion, burstCount
uniform vec4 uLight;   // intensity, bloom, contrast, flash
uniform vec4 uComp;    // focusX, focusY, spread, depth
uniform vec4 uComp2;   // horizon, softness, grain, aspect
uniform float uContour[16];
uniform float uWeight;
`;

export const COMMON = /* glsl */ `
const float TAU = 6.28318530718;
const float PI = 3.14159265359;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
/* smooth value noise, -1..1 */
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y) * 2.0 - 1.0;
}
float tri(float x) { return abs(fract(x / TAU + 0.25) * 4.0 - 2.0) - 1.0; }

/* the generated ramp: 0 = cool/dim .. 1 = warm/bright */
vec3 palette(float t) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  vec3 c = mix(uPal0, uPal1, clamp(t, 0.0, 1.0));
  c = mix(c, uPal2, clamp(t - 1.0, 0.0, 1.0));
  c = mix(c, uPal3, clamp(t - 2.0, 0.0, 1.0));
  c = mix(c, uPal4, clamp(t - 3.0, 0.0, 1.0));
  return c;
}
`;
