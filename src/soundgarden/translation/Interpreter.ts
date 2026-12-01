import type { AudioFeatures } from '../dsp/types';
import { SPECTRUM_BINS } from '../dsp/types';
import { clamp, clamp01, ema, smoothstep } from '../dsp/mathutil';
import { CONTOUR_BINS, type Interpreter, type MusicalInterpretation } from './types';

/** Time constants (seconds) for the three musical time scales. Tunable. */
export const TIME_SCALES = {
  short: { impactDecay: 0.16, momentary: 0.08, body: 0.12, air: 0.1 },
  medium: { energy: 1.6, activity: 3, texture: 2.2, rhythm: 2.5 },
  long: { sustained: 14, stability: 12, spectrum: 20, momentum: 1.2 },
} as const;

export function createInterpretation(): MusicalInterpretation {
  return {
    listening: 0,
    impact: 0, impactLow: 0, impactHigh: 0, impactCount: 0, momentary: 0, body: 0, air: 0,
    energy: 0, activity: 0, irregularity: 0, pace: 0, rhythmicity: 0, tempoNorm: 0,
    brightness: 0.3, roughness: 0, tonalness: 0, lowWeight: 0.5, spectralWidth: 0.2, sparkle: 0, change: 0,
    sustainedEnergy: 0, sustainedBrightness: 0.3, sustainedTonalness: 0, stability: 0.5, novelty: 0, momentum: 0, dynamism: 0,
    contour: new Float32Array(CONTOUR_BINS),
  };
}

/**
 * Default interpreter: derives musical behaviour from measured features using exponential
 * averages on three time scales. It never classifies genre; every value is computed from the
 * features of the passage itself.
 */
export class FeatureInterpreter implements Interpreter {
  private readonly out = createInterpretation();
  private onsetRate = 0;
  private shapeChange = 0;
  private readonly prevSpectrum = new Float32Array(SPECTRUM_BINS);
  private readonly midSpectrum = new Float32Array(SPECTRUM_BINS);
  private readonly longSpectrum = new Float32Array(SPECTRUM_BINS);
  private lastOnsetCount = 0;

  reset(): void {
    Object.assign(this.out, createInterpretation());
    this.onsetRate = 0;
    this.shapeChange = 0;
    this.prevSpectrum.fill(0);
    this.midSpectrum.fill(0);
    this.longSpectrum.fill(0);
    this.lastOnsetCount = 0;
  }

  interpret(f: AudioFeatures, dtIn: number): MusicalInterpretation {
    const dt = clamp(dtIn, 0.001, 0.1);
    const o = this.out;
    const S = TIME_SCALES;
    const sig = f.signal;

    o.listening = ema(o.listening, sig, dt, 1.0);

    // ---- short term -----------------------------------------------------------------------
    const decay = Math.exp(-dt / S.short.impactDecay);
    o.impact *= decay;
    o.impactLow *= decay;
    o.impactHigh *= decay;
    if (f.onset) {
      const strength = clamp01(0.45 + 0.55 * f.onsetStrength) * (0.4 + 0.6 * f.loudness);
      o.impact = Math.max(o.impact, strength);
      o.impactCount++;
    }
    if (f.onsetLow) o.impactLow = Math.max(o.impactLow, clamp01(0.5 + 0.5 * f.bands.bass));
    if (f.onsetHigh) o.impactHigh = Math.max(o.impactHigh, clamp01(0.5 + 0.5 * f.bands.treble));
    o.momentary = ema(o.momentary, f.loudness, dt, S.short.momentary);
    o.body = ema(o.body, Math.max(f.bands.sub, f.bands.bass), dt, S.short.body);
    o.air = ema(o.air, Math.max(f.bands.treble, 0.7 * f.bands.highMid), dt, S.short.air);

    // ---- medium term ----------------------------------------------------------------------
    o.energy = ema(o.energy, f.loudness, dt, S.medium.energy);
    if (f.onsetCount !== this.lastOnsetCount) {
      // convert onset events to a rate (events/s) via an exponential average of impulses
      this.onsetRate = ema(this.onsetRate, (f.onsetCount - this.lastOnsetCount) / dt, dt, S.medium.activity);
      this.lastOnsetCount = f.onsetCount;
    } else {
      this.onsetRate = ema(this.onsetRate, 0, dt, S.medium.activity);
    }
    o.change = ema(o.change, f.flux, dt, S.medium.texture);
    const activityRaw = clamp01(this.onsetRate / 7) * 0.65 + 0.35 * o.change;
    o.activity = ema(o.activity, activityRaw * sig, dt, S.medium.activity * 0.5);
    o.rhythmicity = ema(o.rhythmicity, f.rhythmRegularity, dt, S.medium.rhythm);
    o.tempoNorm = ema(o.tempoNorm, f.tempoBpm > 0 ? clamp01((f.tempoBpm - 55) / 145) : 0, dt, S.medium.rhythm);
    o.pace = Math.max(o.activity, o.tempoNorm * o.rhythmicity);
    o.irregularity = o.activity * (1 - o.rhythmicity);

    const brightRaw = 0.7 * f.centroid + 0.3 * f.rolloff;
    if (sig > 0.05) o.brightness = ema(o.brightness, brightRaw, dt, S.medium.texture);
    const roughRaw = 0.5 * f.flatness + 0.35 * (1 - f.harmonicity) + 0.15 * f.flux;
    o.roughness = ema(o.roughness, roughRaw * sig, dt, S.medium.texture);
    const tonalRaw = 0.6 * f.harmonicity + 0.4 * (1 - f.flatness);
    o.tonalness = ema(o.tonalness, tonalRaw * sig, dt, S.medium.texture);
    o.lowWeight = ema(o.lowWeight, sig > 0.05 ? clamp01((f.lowShare - 0.3) / 0.65) : 0.5, dt, S.medium.texture);
    if (sig > 0.05) o.spectralWidth = ema(o.spectralWidth, f.spread, dt, S.medium.texture);
    o.sparkle = ema(o.sparkle, clamp01(0.55 * f.bands.treble + 0.45 * f.bands.highMid) * sig, dt, S.medium.texture * 0.6);

    // ---- long term ------------------------------------------------------------------------
    o.sustainedEnergy = ema(o.sustainedEnergy, f.loudness, dt, S.long.sustained);
    if (sig > 0.05) o.sustainedBrightness = ema(o.sustainedBrightness, brightRaw, dt, S.long.sustained);
    o.sustainedTonalness = ema(o.sustainedTonalness, tonalRaw * sig, dt, S.long.stability);

    // spectral shape: frame-to-frame change (instability) and medium-vs-long distance (novelty)
    let dFrame = 0;
    let dSection = 0;
    const sp = f.spectrum;
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      dFrame += Math.abs(sp[i] - this.prevSpectrum[i]);
      this.prevSpectrum[i] = sp[i];
      this.midSpectrum[i] = ema(this.midSpectrum[i], sp[i], dt, 3);
      this.longSpectrum[i] = ema(this.longSpectrum[i], sp[i], dt, S.long.spectrum);
      dSection += Math.abs(this.midSpectrum[i] - this.longSpectrum[i]);
    }
    this.shapeChange = ema(this.shapeChange, (dFrame / SPECTRUM_BINS) * sig, dt, 4);
    const noveltyRaw = clamp01((dSection / SPECTRUM_BINS) * 6) * smoothstep(0.1, 0.4, o.listening);
    o.novelty = ema(o.novelty, noveltyRaw, dt, 2);
    const steady = 1 - clamp01(this.shapeChange * 9);
    const stabRaw = 0.45 * o.sustainedTonalness + 0.35 * steady + 0.2 * (1 - o.novelty);
    o.stability = ema(o.stability, sig > 0.05 ? stabRaw : 0.5, dt, S.long.stability);

    // coarse contour of the spectrum: group the log-spaced bins, fast attack / slower release
    const per = SPECTRUM_BINS / CONTOUR_BINS;
    for (let c = 0; c < CONTOUR_BINS; c++) {
      let s = 0;
      for (let k = 0; k < per; k++) s += sp[Math.floor(c * per) + k] ?? 0;
      const v = s / per;
      o.contour[c] = ema(o.contour[c] ?? 0, v, dt, v > (o.contour[c] ?? 0) ? 0.04 : 0.25);
    }

    o.momentum = ema(o.momentum, clamp(o.energy - o.sustainedEnergy, -1, 1), dt, S.long.momentum);
    o.dynamism = Math.abs(o.momentum);
    return o;
  }
}
