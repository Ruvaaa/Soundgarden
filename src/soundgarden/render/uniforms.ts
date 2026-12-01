import { clamp01 } from '../dsp/mathutil';
import { CONTOUR_BINS } from '../types';
import type { Rgb, VisualParameters } from '../types';
import type { Uniforms } from './types';

const u = <T extends number | number[] | Float32Array>(value: T) => ({ value });

/**
 * The bridge between VisualParameters and the GPU. All shaders read the same
 * packed uniforms, so every environment interprets one set of parameters.
 *
 *   uMorph    (organic, angular, fragmented, layered)
 *   uGeo      (curvature, fragmentation, complexity, scale)
 *   uGeo2     (detail, symmetry, wave, seed)
 *   uMotion   (speed, turbulence, flow, pulse)
 *   uMotion2  (dirX, dirY, sway, rotation)
 *   uPart     (density, velocity, size, sparkle)
 *   uPart2    (burst, burstSize, cohesion, burstCount)
 *   uLight    (intensity, bloom, contrast, flash)
 *   uComp     (focusX, focusY, spread, depth)
 *   uComp2    (horizon, softness, grain, aspect)
 */
export function createCommonUniforms(): Uniforms {
  const v3 = (): number[] => [0, 0, 0];
  return {
    uTime: u(0),
    uRes: u([1, 1]),
    uPixelRatio: u(1),
    uPal0: u(v3()),
    uPal1: u(v3()),
    uPal2: u(v3()),
    uPal3: u(v3()),
    uPal4: u(v3()),
    uBgTop: u(v3()),
    uBgBot: u(v3()),
    uGlow: u(v3()),
    uMorph: u([0.2, 0.2, 0.2, 0.2]),
    uGeo: u([0.6, 0.3, 0.4, 0.6]),
    uGeo2: u([0.4, 0.5, 0.2, 1]),
    uMotion: u([0.3, 0, 0, 0]),
    uMotion2: u([0, 1, 0.5, 0]),
    uPart: u([0.4, 0.3, 0.5, 0.2]),
    uPart2: u([0, 0.5, 0.5, 0]),
    uLight: u([0.4, 0.4, 0.5, 0]),
    uComp: u([0, 0, 0.5, 0.5]),
    uComp2: u([0.5, 0.7, 0.2, 1]),
    uContour: u(new Float32Array(CONTOUR_BINS)),
  };
}

function set3(t: { value: number | number[] | Float32Array }, c: Readonly<Rgb>): void {
  const a = t.value as number[];
  a[0] = c[0];
  a[1] = c[1];
  a[2] = c[2];
}

function set4(t: { value: number | number[] | Float32Array }, a0: number, a1: number, a2: number, a3: number): void {
  const a = t.value as number[];
  a[0] = a0;
  a[1] = a1;
  a[2] = a2;
  a[3] = a3;
}

/**
 * Copies the current VisualParameters into the shared uniforms (no allocation).
 * `clock` is the renderer's own animation clock (integrated from dt x speed), so changing speed never jumps the picture.
 */
export function writeUniforms(un: Uniforms, p: Readonly<VisualParameters>, clock: number, width: number, height: number, pixelRatio: number): void {
  const get = (k: string) => un[k] as { value: number | number[] | Float32Array };
  get('uTime').value = clock;
  const res = get('uRes').value as number[];
  res[0] = width;
  res[1] = height;
  get('uPixelRatio').value = pixelRatio;
  const s = p.colour.stops;
  set3(get('uPal0'), s[0]);
  set3(get('uPal1'), s[1]);
  set3(get('uPal2'), s[2]);
  set3(get('uPal3'), s[3]);
  set3(get('uPal4'), s[4]);
  set3(get('uBgTop'), p.colour.bg0);
  set3(get('uBgBot'), p.colour.bg1);
  set3(get('uGlow'), p.colour.accent);
  const organic = 1 - p.angularity;
  set4(get('uMorph'), organic, p.angularity, p.fragmentation, p.layering);
  set4(get('uGeo'), organic, p.fragmentation, p.complexity, p.scale);
  // "wave-likeness": smooth, flowing, unbroken structure
  const wave = clamp01(0.55 * organic + 0.35 * p.flow + 0.1 * (1 - p.fragmentation));
  set4(get('uGeo2'), p.detail, p.symmetry, wave, p.seed);
  set4(get('uMotion'), p.speed, p.turbulence, p.flow, p.pulse);
  set4(get('uMotion2'), Math.cos(p.flowAngle), Math.sin(p.flowAngle), p.sway, 0.3 * (p.swell - 0.3));
  set4(get('uPart'), p.density, p.particleEnergy, p.particleSize, p.sparkle);
  set4(get('uPart2'), p.pulse, 0.3 + 0.7 * p.scale, p.cohesion, p.eventCount);
  set4(get('uLight'), p.intensity, p.glow, p.contrast, Math.max(0.7 * p.pulse, p.shatter));
  set4(get('uComp'), p.focusX, p.focusY, p.spread, p.layering);
  set4(get('uComp2'), p.horizon, p.softness, p.texture, width / Math.max(1, height));
  (get('uContour').value as Float32Array).set(p.contour);
}
