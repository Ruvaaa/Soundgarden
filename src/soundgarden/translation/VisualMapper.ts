import { clamp, clamp01, ema } from '../dsp/mathutil';
import { ColourEngine, createPalette, type PaletteOverride } from './colour';
import { FLOW, MAPPING, type ParamSpec, type Term } from './mappingConfig';
import {
  type Contribution,
  type Explanation,
  type MusicalInterpretation,
  type PaletteColours,
  CONTOUR_BINS,
  type ScalarKey,
  type VisualMapper,
  type VisualParameters,
  type VisualScalars,
} from './types';

export function createScalars(): VisualScalars {
  return {
    angularity: 0.2, fragmentation: 0, layering: 0.2, complexity: 0.2, scale: 0.4, detail: 0.2, symmetry: 0.2,
    speed: 0.3, flowAngle: Math.PI / 2, turbulence: 0.1, flow: 0.3, sway: 0.3,
    density: 0.2, particleEnergy: 0.2, particleSize: 0.4, cohesion: 0.3, sparkle: 0.1,
    intensity: 0.2, glow: 0.3, contrast: 0.3, texture: 0.1, softness: 0.4,
    focusX: 0.5, focusY: 0.45, spread: 0.3, horizon: 0.3,
  };
}

export function createParameters(): VisualParameters {
  return {
    ...createScalars(),
    listening: 0,
    colour: createPalette(),
    contour: new Float32Array(CONTOUR_BINS),
    seed: 1,
    eventCount: 0,
    pulse: 0, pulseLow: 0, pulseHigh: 0, shatter: 0, swell: 0, air: 0,
    environment: { ribbons: 1, garden: 0, waves: 0 },
    dominant: 'ribbons',
  };
}

export const termValue = (i: MusicalInterpretation, t: Term): number => {
  const v = i[t.src] as number; // term sources are scalar descriptors (contour is not mappable)
  return t.inv ? 1 - v : v;
};

export const scoreTerms = (i: MusicalInterpretation, bias: number, terms: Term[]): number => {
  let s = bias;
  for (const t of terms) s += t.w * termValue(i, t);
  return s;
};

/**
 * Default mapper: applies the declarative MAPPING table, then smooths and slew-limits each result.
 * Pure function of the interpretation stream and time (no randomness), so identical music always
 * produces identical visuals.
 */
export class TableVisualMapper implements VisualMapper {
  private readonly raw = new Map<ScalarKey, number>();
  private readonly colour = new ColourEngine();
  private readonly specs: readonly ParamSpec[];
  private flowPhase = 0;
  private fx = 0.5;
  private shatterEnv = 0;
  paletteOverride: PaletteOverride | null = null;
  private lastInterp: MusicalInterpretation | null = null;
  private lastPalette: PaletteColours | null = null;

  constructor(specs: readonly ParamSpec[] = MAPPING) {
    this.specs = specs;
  }

  reset(): void {
    this.raw.clear();
    this.colour.reset();
    this.flowPhase = 0;
    this.fx = 0.5;
    this.shatterEnv = 0;
    this.lastInterp = null;
  }

  map(i: MusicalInterpretation, dt: number, _time: number, out: VisualParameters): void {
    this.lastInterp = i;
    const d = clamp(dt, 0.001, 0.1);
    const outRec = out as unknown as Record<ScalarKey, number>;

    for (const s of this.specs) {
      const target = clamp01(scoreTerms(i, s.bias, s.terms));
      const prev = this.raw.get(s.key) ?? clamp01((outRec[s.key] - s.lo) / (s.hi - s.lo));
      // exponential approach, then cap the rate of change
      let next = ema(prev, target, d, s.tau);
      const step = s.maxRate * d;
      next = clamp(next, prev - step, prev + step);
      this.raw.set(s.key, next);
      outRec[s.key] = s.lo + next * (s.hi - s.lo);
    }

    // idle breathing: when nothing is playing, keep the scene gently alive (clearly not audio-driven)
    const idle = 1 - i.listening;
    if (idle > 0.01) {
      const breath = 0.5 + 0.5 * Math.sin(_time * 0.4);
      out.intensity = Math.max(out.intensity, 0.16 + 0.1 * breath * idle);
      out.speed = Math.max(out.speed, 0.2 + 0.08 * breath * idle);
    }

    // direction of flow: spectral tilt + build/fall, with a slow tempo-paced sway
    this.flowPhase += d * (FLOW.wobbleRate.slow + FLOW.wobbleRate.tempo * i.tempoNorm);
    const angle =
      FLOW.base +
      (i.sustainedBrightness - 0.5) * FLOW.brightnessTilt +
      i.momentum * FLOW.momentumPush +
      FLOW.wobble * Math.sin(this.flowPhase);
    out.flowAngle = angle;

    // horizontal focus drifts along the flow direction, drawn back toward the middle
    this.fx = clamp(this.fx + Math.cos(angle) * 0.012 * d * (0.3 + out.speed) - (this.fx - 0.5) * 0.08 * d, 0.25, 0.75);
    out.focusX = this.fx;

    // ---- short-term events (transients) -------------------------------------------------
    out.pulse = i.impact;
    out.eventCount = i.impactCount;
    out.contour.set(i.contour);
    out.pulseLow = i.impactLow;
    out.pulseHigh = i.impactHigh;
    out.swell = i.body;
    out.air = i.air;
    // strong transients cause structural events; the sharper the music, the sharper the event
    this.shatterEnv = Math.max(this.shatterEnv * Math.exp(-d / 0.2), i.impact * (0.2 + 0.8 * out.angularity));
    out.shatter = this.shatterEnv;
    out.listening = i.listening;

    this.colour.update(i, d, out.colour, this.paletteOverride);
    this.lastPalette = out.colour;
  }

  /** The current mapping, term by term, for display. */
  explain(): Explanation[] {
    const i = this.lastInterp;
    if (!i) return [];
    return this.specs.map((s): Explanation => {
      const contributions: Contribution[] = [{ label: 'baseline', value: s.bias }];
      for (const t of s.terms) {
        contributions.push({ label: t.inv ? `less ${t.src}` : t.src, value: t.w * termValue(i, t) });
      }
      contributions.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
      const raw = this.raw.get(s.key) ?? 0;
      return { key: s.key, label: s.label, value: s.lo + raw * (s.hi - s.lo), contributions, responseSeconds: s.tau };
    });
  }

  explainColour(): string[] {
    return this.lastInterp ? ColourEngine.explain(this.lastInterp, this.lastPalette ?? createPalette(), this.paletteOverride) : [];
  }

}
