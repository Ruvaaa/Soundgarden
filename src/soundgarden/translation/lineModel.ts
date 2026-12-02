import type { AudioFeatures } from '../dsp/types';
import { CONTOUR_BINS } from './types';
import type { MusicalInterpretation, Rgb } from './types';
import { clamp, clamp01, ema, mulberry32, wrapDeg } from '../dsp/mathutil';
import { oklchToSrgb } from './colour';

/**
 * LINE MODEL: Soundgarden's visual is ONE horizontal line in dark space.
 * Every property of the line and of the backdrop is an explicit formula of named aspects of the sound.
 * There are no presets and no randomness (the seed only offsets harmonic phases), so identical audio gives an identical picture.
 *
 *   inputs  (from the interpretation stage)         what they mean
 *   ν       beat rate in Hz = tempo / 60            rhythm
 *   E, M    energy (≈1.6 s), momentary (≈0.08 s)    loudness on two time scales
 *   B       brightness (spectral centroid, 0..1)    where the sound sits in frequency
 *   W       spectralWidth                           how spread out the spectrum is
 *   R       roughness                               noisiness / harshness
 *   X       change (spectral flux, ≈2 s)            how quickly the sound is changing
 *   S       stability (≈12 s)                       how steady its harmonic identity is
 *   Z       zero-crossing rate                      raw noisiness of the waveform
 *   I       irregularity                            activity that doesn't follow the pulse
 *   impact  transient strength (decays in ~0.16 s)  hits
 */

/** One row per formula: shown in the UI next to the live value. `text` mirrors the code in LineModel.update(). */
export interface LineFormula {
  id: string;
  group: 'line' | 'space';
  label: string;
  text: string;
  unit: string;
}

export const LINE_FORMULAS: readonly LineFormula[] = [
  { id: 'emerge', group: 'line', label: 'Emergence', text: 'drive = 0.45·E + 0.35·activity + 0.2·W   target = smoothstep(0.12, 0.62, drive)·listening   (rises over ~3 s, fades over ~9 s)', unit: '' },
  { id: 'beat', group: 'line', label: 'Travel speed', text: 'ν = tempo/60   φ ← φ + 2π·ν·dir·dt', unit: 'Hz' },
  { id: 'cycles', group: 'line', label: 'Wave count', text: 'k = 1 + 7·B', unit: 'waves' },
  { id: 'amp', group: 'line', label: 'Height', text: 'A = 0.04 + 0.34·(0.55·E + 0.45·M)^0.8', unit: '' },
  { id: 'harmonics', group: 'line', label: 'Harmonics', text: 'n = 1 + 5·W   weight(h) = h^−p', unit: '' },
  { id: 'rolloff', group: 'line', label: 'Harmonic roll-off', text: 'p = 2 − 1.2·B', unit: '' },
  { id: 'angular', group: 'line', label: 'Angularity', text: 'a = ½·R + ½·X   (sine → triangle → square)', unit: '' },
  { id: 'jitter', group: 'line', label: 'Jitter', text: 'j = 0.5·Z·R   spatial freq = 20 + 60·Z', unit: '' },
  { id: 'warp', group: 'line', label: 'Time warp', text: 'u′ = u + 0.15·I·sin(2πu + 0.3φ)', unit: '' },
  { id: 'spike', group: 'line', label: 'Hit position', text: 'x₀ = 2·B − 1   height = impact   width = 0.04 + 0.3·(1 − B)', unit: '' },
  { id: 'bgHue', group: 'space', label: 'Space hue', text: 'h = 265° − 300°·B   (glides, τ = (0.6 + 14·S) / (1 + 3·X))', unit: '°' },
  { id: 'bgLight', group: 'space', label: 'Space lightness', text: 'L = (0.015 + 0.2·E^1.1 + 0.1·impact)·(1 − 0.75·emergence)', unit: '' },
  { id: 'bgChroma', group: 'space', label: 'Space colour', text: 'C = 0.05 + 0.22·(0.6·E + 0.4·sparkle)', unit: '' },
  { id: 'lineHue', group: 'space', label: 'Line hue', text: 'h_line = h + 20° + 150°·R', unit: '°' },
];

const MAX_IMPULSES = 8;
const MAX_HARMONICS = 6;

/** Everything the renderer needs. Colours are display sRGB 0..1. */
export interface LineStyle {
  /** space: vertical gradient colours (edge → centre band) */
  bgEdge: Rgb;
  bgMid: Rgb;
  /** hue offsets for the left and right of the space (the spread of the spectrum) */
  bgLeft: Rgb;
  bgRight: Rgb;
  line: Rgb;
  glow: Rgb;
  lineWidth: number; // css px
  glowRadius: number; // css px
  /** vertical position of the line: 0 = centre */
  centreY: number;
}

export interface LineOverrides {
  sensitivity: number;
  seed: number;
}

const TAU = Math.PI * 2;
const tri = (x: number): number => (2 / Math.PI) * Math.asin(Math.sin(x));
const fract = (x: number): number => x - Math.floor(x);
const hash = (n: number): number => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);
function vnoise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const s = f * f * (3 - 2 * f);
  return (hash(i) * (1 - s) + hash(i + 1) * s) * 2 - 1;
}

export class LineModel {
  /** live value of every formula, by id (for the inspector) */
  readonly values: Record<string, number> = Object.fromEntries(LINE_FORMULAS.map((f) => [f.id, 0]));
  readonly style: LineStyle = {
    bgEdge: [0, 0, 0], bgMid: [0, 0, 0], bgLeft: [0, 0, 0], bgRight: [0, 0, 0], line: [1, 1, 1], glow: [1, 1, 1],
    lineWidth: 2, glowRadius: 12, centreY: 0,
  };
  overrides: LineOverrides = { sensitivity: 1, seed: 1 };
  /** 0 = only the line (silence) … 1 = the full world has grown out of it. Slow in both directions. */
  emergence = 0;

  // ---- state that integrates over time ----
  private phase = 0;
  private nu = 0.15;
  private dir = 1;
  private hue = 265;
  private lastImpactCount = 0;
  private time = 0;
  private readonly imp = { x0: new Float32Array(MAX_IMPULSES), age: new Float32Array(MAX_IMPULSES).fill(99), power: new Float32Array(MAX_IMPULSES), width: new Float32Array(MAX_IMPULSES), sign: new Float32Array(MAX_IMPULSES) };
  private impNext = 0;

  // ---- per-frame constants used by sample() ----
  private k = 1;
  private amp = 0.04;
  private nHarm = 1;
  private rolloff = 2;
  private angular = 0;
  private jitter = 0;
  private jitterFreq = 20;
  private warp = 0;
  private contour: Float32Array = new Float32Array(CONTOUR_BINS);
  private phases = new Float32Array(MAX_HARMONICS);
  private seedApplied = -1;
  private noiseT = 0;

  reset(): void {
    this.phase = 0;
    this.nu = 0.15;
    this.hue = 265;
    this.emergence = 0;
    this.imp.age.fill(99);
    this.imp.power.fill(0);
    this.lastImpactCount = 0;
  }

  setSeed(seed: number): void {
    this.overrides.seed = seed;
  }

  /** Advances the model by dt seconds from the current audio. */
  update(f: AudioFeatures, i: MusicalInterpretation, dtIn: number): void {
    const dt = clamp(dtIn, 0.001, 0.1);
    this.time += dt;
    const v = this.values;
    const g = this.overrides.sensitivity;
    const listening = i.listening;

    if (this.seedApplied !== this.overrides.seed) {
      const rnd = mulberry32(Math.round(this.overrides.seed * 7919));
      for (let h = 0; h < MAX_HARMONICS; h++) this.phases[h] = rnd() * TAU;
      this.seedApplied = this.overrides.seed;
    }

    const E = clamp01(i.energy * g);
    const M = clamp01(i.momentary * g);
    const B = clamp01(i.brightness);
    const W = clamp01(i.spectralWidth);
    const R = clamp01(i.roughness);
    const X = clamp01(i.change);
    const S = clamp01(i.stability);
    const Z = clamp01(f.zcr);
    const I = clamp01(i.irregularity);

    // ---- LINE ----------------------------------------------------------------------------
    // travel: one wavelength passes per beat. Tempo is smoothed so tracker jitter never jerks the line.
    const tempoHz = f.tempoBpm > 0 && listening > 0.3 ? f.tempoBpm / 60 : 0.12 + 1.2 * i.pace * listening;
    this.nu = ema(this.nu, tempoHz, dt, 0.8);
    if (i.dynamism > 0.08) this.dir = ema(this.dir, i.momentum >= 0 ? 1 : -1, dt, 2); // building → right, falling → left
    this.phase += TAU * this.nu * this.dir * dt;
    v.beat = this.nu;

    this.k = 1 + 7 * B;
    v.cycles = this.k;
    this.amp = 0.04 + 0.34 * Math.pow(0.55 * E + 0.45 * M, 0.8);
    v.amp = this.amp;
    this.nHarm = 1 + 5 * W;
    v.harmonics = this.nHarm;
    this.rolloff = 2 - 1.2 * B;
    v.rolloff = this.rolloff;
    this.angular = clamp01(0.5 * R + 0.5 * X);
    v.angular = this.angular;
    this.jitter = 0.5 * Z * R;
    this.jitterFreq = 20 + 60 * Z;
    v.jitter = this.jitter;
    this.warp = 0.15 * I;
    v.warp = this.warp;
    this.contour = i.contour;
    this.noiseT += dt * (0.6 + 2 * X);

    // hits: a spike appears where the sound sits in frequency (low = left, bright = right), then travels outward and fades
    if (i.impactCount !== this.lastImpactCount) {
      const n = this.impNext;
      this.impNext = (n + 1) % MAX_IMPULSES;
      this.imp.x0[n] = 2 * B - 1;
      this.imp.age[n] = 0;
      this.imp.power[n] = clamp01(i.impact * g);
      this.imp.width[n] = 0.04 + 0.3 * (1 - B);
      this.imp.sign[n] = i.impactLow >= i.impactHigh ? 1 : -1;
      this.lastImpactCount = i.impactCount;
    }
    for (let n = 0; n < MAX_IMPULSES; n++) this.imp.age[n] += dt;
    v.spike = 2 * B - 1;

    // ---- EMERGENCE: how much of a world has grown out of the line ---------------------------------
    const drive = 0.45 * E + 0.35 * clamp01(i.activity) + 0.2 * W;
    const x = clamp01((drive - 0.12) / (0.62 - 0.12));
    const target = x * x * (3 - 2 * x) * clamp01(listening * 1.5);
    this.emergence = ema(this.emergence, target, dt, target > this.emergence ? 3 : 9);
    v.emerge = this.emergence;

    // ---- SPACE ---------------------------------------------------------------------------
    const hueTarget = 265 - 300 * B;
    const tau = (0.6 + 14 * S) / (1 + 3 * X);
    const dh = ((hueTarget - this.hue + 540) % 360) - 180; // shortest way round the colour wheel
    this.hue = wrapDeg(this.hue + dh * (1 - Math.exp(-dt / tau)));
    // as the world grows out of the line it supplies the atmosphere, so the plain tinted space steps back
    const L = (0.015 + 0.2 * Math.pow(E, 1.1) + 0.1 * clamp01(i.impact)) * (1 - 0.75 * this.emergence);
    const C = 0.05 + 0.22 * (0.6 * E + 0.4 * clamp01(i.sparkle));
    const lineHue = wrapDeg(this.hue + 20 + 150 * R);
    v.bgHue = this.hue;
    v.bgLight = L;
    v.bgChroma = C;
    v.lineHue = lineHue;

    const s = this.style;
    const spread = 40 * W; // spectral width pulls the left and right of the space apart in hue
    oklchToSrgb(0.004, 0, 0, s.bgEdge);
    oklchToSrgb(L, C, this.hue, s.bgMid);
    oklchToSrgb(L, C, wrapDeg(this.hue - spread), s.bgLeft);
    oklchToSrgb(L, C, wrapDeg(this.hue + spread), s.bgRight);
    oklchToSrgb(0.9, 0.05 + 0.12 * clamp01(i.tonalness), lineHue, s.line);
    oklchToSrgb(0.78, 0.14 + 0.1 * E, lineHue, s.glow);
    s.lineWidth = 1.2 + 3 * M;
    s.glowRadius = 6 + 40 * E;
    s.centreY = 0;
  }

  /** As the world emerges, the line takes on the world's palette so the two read as one picture. */
  harmonise(accent: Rgb, light: Rgb): void {
    const m = clamp01(this.emergence * 1.2);
    const s = this.style;
    for (let c = 0; c < 3; c++) {
      s.glow[c] = s.glow[c] + (accent[c] - s.glow[c]) * 0.85 * m;
      s.line[c] = s.line[c] + (light[c] - s.line[c]) * 0.7 * m;
    }
  }

  /** Height of the line at u in 0..1 (left to right), in units of half the stage height, −1..1. */
  sample(u: number): number {
    const warped = u + this.warp * Math.sin(TAU * u + 0.3 * this.phase);
    const a = this.angular;
    // harmonic series: sum of h^−p weighted waves, each morphing sine → triangle with angularity
    let sum = 0;
    let norm = 0;
    const top = Math.min(MAX_HARMONICS, Math.ceil(this.nHarm));
    for (let h = 1; h <= top; h++) {
      // the last harmonic fades in as n grows past an integer, so the shape changes continuously
      const w = Math.pow(h, -this.rolloff) * Math.min(1, Math.max(0, this.nHarm - (h - 1)));
      const th = h * (TAU * this.k * warped - this.phase) + this.phases[h - 1];
      sum += w * ((1 - a) * Math.sin(th) + a * tri(th));
      norm += w;
    }
    let y = norm > 0 ? sum / norm : 0;
    const drive = 1 + 5 * a * a; // angular sounds drive the wave toward a square
    y = Math.tanh(drive * y) / Math.tanh(drive);

    // the spectrum itself shapes the height along the line: low frequencies on the left, high on the right
    const c = clamp01(u) * (CONTOUR_BINS - 1);
    const c0 = Math.floor(c);
    const c1 = Math.min(CONTOUR_BINS - 1, c0 + 1);
    const spec = (this.contour[c0] ?? 0) * (1 - (c - c0)) + (this.contour[c1] ?? 0) * (c - c0);
    y *= this.amp * (0.5 + 1.2 * Math.pow(clamp01(spec), 0.7));

    y += this.jitter * this.amp * vnoise(u * this.jitterFreq + this.noiseT * 3 + this.overrides.seed * 13);

    // edges relax toward the horizon so the line always reads as a horizontal line
    y *= 0.25 + 0.75 * Math.pow(Math.sin(Math.PI * clamp01(u)), 0.5);

    // hits
    const x = 2 * u - 1;
    for (let n = 0; n < MAX_IMPULSES; n++) {
      const age = this.imp.age[n];
      const p = this.imp.power[n];
      if (p <= 0.01 || age > 2.5) continue;
      const decay = Math.exp(-age / 0.6);
      const w = this.imp.width[n] * (1 + 0.8 * age);
      const travel = 1.2 * age;
      const g1 = Math.exp(-(((x - this.imp.x0[n] - travel) / w) ** 2));
      const g2 = Math.exp(-(((x - this.imp.x0[n] + travel) / w) ** 2));
      y += this.imp.sign[n] * p * decay * 0.55 * (g1 + g2) * (age < 0.05 ? age / 0.05 : 1);
    }
    return clamp(y, -0.95, 0.95);
  }
}
