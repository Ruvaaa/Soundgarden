import type { AudioFeatures } from '../dsp/types';
import { clamp01 } from '../dsp/mathutil';
import { PALETTE_OVERRIDES } from './colour';
import { MAPPING } from './mappingConfig';
import { createInterpretation, FeatureInterpreter } from './Interpreter';
import { EnvironmentDirector } from './EnvironmentDirector';
import { createParameters, TableVisualMapper } from './VisualMapper';
import {
  type Explanation,
  type Interpreter,
  type MusicalInterpretation,
  NO_OVERRIDES,
  type Overrides,
  type ScalarKey,
  type VisualMapper,
  type VisualParameters,
} from './types';

/**
 * Soundgarden's translation engine.
 *
 *   AudioFeatures ──▶ Interpreter ──▶ MusicalInterpretation ──▶ VisualMapper ──▶ VisualParameters
 *    (measured)        (meaning, 3 time scales)                    (declarative table, colour engine)
 *
 * It has no dependency on Web Audio, the DOM, React or Three.js. Interpreter and mapper are
 * interfaces, so a learned model can replace either stage without touching anything else.
 *
 * Creative overrides (the playground) are applied last, on top of the autonomous result. With no
 * overrides the output is a pure function of the feature stream.
 */
export class TranslationEngine {
  readonly params: VisualParameters = createParameters();
  readonly director = new EnvironmentDirector();
  private interpreter: Interpreter;
  private mapper: VisualMapper;
  private overrides: Overrides = { ...NO_OVERRIDES };
  private scaled: MusicalInterpretation | null = null;
  private smoothPins = new Map<ScalarKey, number>();
  /** the autonomous (un-overridden) value of each pinned parameter, for display */
  readonly autonomous: Partial<Record<ScalarKey, number>> = {};
  interpretation: MusicalInterpretation;

  constructor(opts: { interpreter?: Interpreter; mapper?: VisualMapper } = {}) {
    this.interpreter = opts.interpreter ?? new FeatureInterpreter();
    this.mapper = opts.mapper ?? new TableVisualMapper();
    this.interpretation = createInterpretation();
  }

  setOverrides(o: Partial<Overrides>): void {
    this.overrides = { ...this.overrides, ...o };
    if (this.mapper instanceof TableVisualMapper) {
      this.mapper.paletteOverride = PALETTE_OVERRIDES.find((p) => p.id === this.overrides.palette) ?? null;
    }
  }

  getOverrides(): Overrides {
    return this.overrides;
  }

  reset(): void {
    this.interpreter.reset();
    this.mapper.reset();
    this.director.reset();
    this.smoothPins.clear();
  }

  update(features: AudioFeatures, dt: number): VisualParameters {
    const raw = this.interpreter.interpret(features, dt);
    this.interpretation = raw;
    const interp = this.applySensitivity(raw);
    const time = features.time;

    this.mapper.map(interp, dt, time, this.params);
    this.params.seed = this.overrides.seed;

    // snapshot autonomous values before any pins replace them
    for (const k of ['speed', 'density', 'complexity', 'angularity'] as const) this.autonomous[k] = this.params[k];

    this.applyPins(dt);

    this.director.update(interp, dt, this.overrides.environment);
    this.params.environment.ribbons = this.director.weights.ribbons;
    this.params.environment.garden = this.director.weights.garden;
    this.params.environment.waves = this.director.weights.waves;
    this.params.dominant = this.director.dominant;
    return this.params;
  }

  /** How the current visuals follow from the music. Allocates; call on demand, not per frame. */
  explain(): { parameters: Explanation[]; colour: string[] } {
    if (this.mapper instanceof TableVisualMapper) {
      return { parameters: this.mapper.explain(), colour: this.mapper.explainColour() };
    }
    return { parameters: [], colour: [] };
  }

  private applySensitivity(i: MusicalInterpretation): MusicalInterpretation {
    const g = this.overrides.sensitivity;
    if (g === 1) return i;
    const s = (this.scaled ??= { ...i });
    Object.assign(s, i);
    const gain = (x: number): number => clamp01(x * g);
    s.impact = gain(i.impact);
    s.impactLow = gain(i.impactLow);
    s.impactHigh = gain(i.impactHigh);
    s.momentary = gain(i.momentary);
    s.body = gain(i.body);
    s.air = gain(i.air);
    s.energy = gain(i.energy);
    s.activity = gain(i.activity);
    s.sparkle = gain(i.sparkle);
    s.sustainedEnergy = gain(i.sustainedEnergy);
    s.irregularity = s.activity * (1 - s.rhythmicity);
    s.pace = Math.max(s.activity, s.tempoNorm * s.rhythmicity);
    return s;
  }

  private applyPins(dt: number): void {
    const o = this.overrides;
    const p = this.params;
    const pin = (key: ScalarKey, value: number | null, lo: number, hi: number): void => {
      if (value === null) {
        this.smoothPins.delete(key);
        return;
      }
      const target = lo + clamp01(value) * (hi - lo);
      const cur = this.smoothPins.get(key) ?? p[key];
      const next = cur + (target - cur) * (1 - Math.exp(-dt / 0.15)); // quick glide, never a snap
      this.smoothPins.set(key, next);
      p[key] = next;
    };
    const range = (k: ScalarKey): [number, number] => {
      const s = MAPPING.find((m) => m.key === k);
      return s ? [s.lo, s.hi] : [0, 1];
    };
    const [sl, sh] = range('speed');
    pin('speed', o.motion, sl, sh);
    if (o.motion !== null) p.particleEnergy = clamp01(o.motion);
    pin('density', o.density, 0, 1);
    pin('complexity', o.complexity, 0, 1);
    pin('angularity', o.shape, 0, 1);
  }
}
